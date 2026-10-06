/*
  # Voice practice (Scholar for Alexa+)

  Lets a signed-in student practise with Scholar's question bank by voice
  (through the Scholar MCP server). Practice is learning only:
    - it never writes study sessions, stats, mastery, streaks, achievements,
      leaderboards or competition data — the Scholar Score is unaffected;
    - answers are graded on the server; the answer key and explanations are
      never returned. A student learns only "correct" / "not quite", so
      practice cannot be used to harvest the key used by graded Prove It
      assessments;
    - at most 20 practice questions per rolling 24 hours, no question repeated
      within 7 days, one answer per question, answers within 30 minutes.

  ## Objects
  - practice_attempts (server-only, RLS on, no client privileges)
  - get_practice_topics()                → subjects/topics with questions
  - get_practice_question(subject, topic) → one question, options shuffled
  - check_practice_answer(attempt, choice) → correct?, today's tally
  All SECURITY DEFINER, search_path = '', identity from auth.uid().
*/

CREATE TABLE IF NOT EXISTS public.practice_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.question_bank(id) ON DELETE CASCADE,
  -- option_order[i] = canonical option index shown at display position i (0-based)
  option_order int[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  chosen_display int,
  correct boolean
);
CREATE INDEX IF NOT EXISTS practice_attempts_user_idx ON public.practice_attempts (user_id, created_at DESC);
ALTER TABLE public.practice_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.practice_attempts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_practice_topics()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE COALESCE((
    SELECT jsonb_agg(jsonb_build_object('subject', subject, 'topic', topic, 'questions', n) ORDER BY subject, topic)
    FROM (SELECT q.subject, q.topic, count(*)::int AS n FROM public.question_bank q WHERE q.active GROUP BY 1, 2) t
  ), '[]'::jsonb) END;
$$;

CREATE OR REPLACE FUNCTION public.get_practice_question(p_subject text DEFAULT NULL, p_topic text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_subject text := NULLIF(btrim(COALESCE(p_subject, '')), '');
  v_topic text := NULLIF(btrim(COALESCE(p_topic, '')), '');
  v_q public.question_bank;
  v_order int[];
  v_attempt uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM public.practice_attempts
      WHERE user_id = v_user AND created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'You have reached today''s limit of 20 practice questions. Come back tomorrow, or study in the Scholar app.'
      USING ERRCODE = '22023';
  END IF;

  SELECT q.* INTO v_q
  FROM public.question_bank q
  WHERE q.active
    AND (v_subject IS NULL OR lower(q.subject) = lower(v_subject))
    AND (v_topic IS NULL OR position(lower(v_topic) in lower(q.topic)) > 0)
    AND NOT EXISTS (
      SELECT 1 FROM public.practice_attempts a
      WHERE a.user_id = v_user AND a.question_id = q.id AND a.created_at > now() - interval '7 days')
  ORDER BY random()
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No new practice questions for that subject or topic right now. Try another topic.'
      USING ERRCODE = 'P0002';
  END IF;

  v_order := ARRAY(SELECT g - 1 FROM generate_series(1, cardinality(v_q.options)) g ORDER BY random());
  INSERT INTO public.practice_attempts (user_id, question_id, option_order)
  VALUES (v_user, v_q.id, v_order)
  RETURNING id INTO v_attempt;

  RETURN jsonb_build_object(
    'attempt_id', v_attempt,
    'subject', v_q.subject,
    'topic', v_q.topic,
    'difficulty', v_q.difficulty,
    'question', v_q.question,
    'options', (SELECT jsonb_agg(v_q.options[o + 1] ORDER BY i) FROM unnest(v_order) WITH ORDINALITY AS u(o, i)),
    'practice_only', true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_practice_answer(p_attempt_id uuid, p_choice int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_a public.practice_attempts;
  v_correct_index int;
  v_topic text;
  v_correct boolean;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_a FROM public.practice_attempts WHERE id = p_attempt_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practice question not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_a.answered_at IS NOT NULL THEN
    RAISE EXCEPTION 'This practice question has already been answered' USING ERRCODE = '22023';
  END IF;
  IF v_a.created_at < now() - interval '30 minutes' THEN
    RAISE EXCEPTION 'This practice question has expired. Ask for a new one.' USING ERRCODE = '22023';
  END IF;
  IF p_choice IS NULL OR p_choice < 0 OR p_choice >= cardinality(v_a.option_order) THEN
    RAISE EXCEPTION 'Choose one of the listed options' USING ERRCODE = '22023';
  END IF;

  SELECT q.correct_index, q.topic INTO v_correct_index, v_topic FROM public.question_bank q WHERE q.id = v_a.question_id;
  v_correct := v_a.option_order[p_choice + 1] = v_correct_index;
  UPDATE public.practice_attempts
  SET answered_at = now(), chosen_display = p_choice, correct = v_correct
  WHERE id = p_attempt_id;

  -- Deliberately no correct option and no explanation (see header).
  RETURN jsonb_build_object(
    'correct', v_correct,
    'topic', v_topic,
    'practice_only', true,
    'today_answered', (SELECT count(*) FROM public.practice_attempts
                       WHERE user_id = v_user AND answered_at > now() - interval '24 hours'),
    'today_correct', (SELECT count(*) FROM public.practice_attempts
                      WHERE user_id = v_user AND correct AND answered_at > now() - interval '24 hours')
  );
END;
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.get_practice_topics()',
    'public.get_practice_question(text, text)',
    'public.check_practice_answer(uuid, int)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

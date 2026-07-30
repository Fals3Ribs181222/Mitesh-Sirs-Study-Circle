-- Schools table so Mitesh Sir (role 'teacher') can manage the list of schools
-- himself instead of it being hardcoded in student-register.html, enroll.html,
-- and assign.html.

CREATE TABLE IF NOT EXISTS public.schools (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL UNIQUE,
    active     boolean NOT NULL DEFAULT true,
    created_at timestamptz DEFAULT now()
);

ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;

-- Public read (unauthenticated student-register.html needs this)
CREATE POLICY "anyone_select_schools" ON public.schools
    FOR SELECT USING (true);

-- Teacher-only writes, reusing existing public.get_my_role() helper
CREATE POLICY "teacher_insert_schools" ON public.schools
    FOR INSERT WITH CHECK (public.get_my_role() = 'teacher');
CREATE POLICY "teacher_update_schools" ON public.schools
    FOR UPDATE USING (public.get_my_role() = 'teacher');
CREATE POLICY "teacher_delete_schools" ON public.schools
    FOR DELETE USING (public.get_my_role() = 'teacher');

-- Seed existing hardcoded values so nothing breaks post-migration
INSERT INTO public.schools (name) VALUES ('JNS'), ('CNMS'), ('Podar')
ON CONFLICT (name) DO NOTHING;

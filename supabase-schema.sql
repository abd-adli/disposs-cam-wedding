-- ==============================================================================
-- SQL Schema for Wedding Disposable Camera
-- Run this in the Supabase Dashboard > SQL Editor
-- ==============================================================================

-- 1. Create the disposable_photos table
CREATE TABLE IF NOT EXISTS public.disposable_photos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_id TEXT NOT NULL,
    photo_url TEXT NOT NULL,
    drive_file_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Add an index on guest_id and created_at for fast query performance
CREATE INDEX IF NOT EXISTS idx_disposable_photos_guest_id ON public.disposable_photos(guest_id);
CREATE INDEX IF NOT EXISTS idx_disposable_photos_created_at ON public.disposable_photos(created_at DESC);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.disposable_photos ENABLE ROW LEVEL SECURITY;

-- 4. Policy: Allow server service role full access
CREATE POLICY "Allow service role full access"
ON public.disposable_photos
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- 5. Policy: Allow anyone (guests) to read photos if you want a public guestbook gallery
CREATE POLICY "Allow public read access to disposable photos"
ON public.disposable_photos
FOR SELECT
TO anon, authenticated
USING (true);

-- 6. (Optional) Policy: Allow anon to insert if using anon key instead of service role key
CREATE POLICY "Allow anon insert to disposable photos"
ON public.disposable_photos
FOR INSERT
TO anon
WITH CHECK (true);

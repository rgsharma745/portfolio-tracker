-- A signed-in client can claim the cooldown but cannot clear it.
revoke execute on function public.release_job_trigger(text, timestamptz) from authenticated;

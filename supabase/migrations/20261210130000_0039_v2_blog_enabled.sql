-- Admin switch to hide Blog & Insights until the first article goes out.
-- On by default so deploying this changes nothing; an admin turns it off from
-- Admin > Review > Site settings. Read by anyone (site_settings_select) and
-- written only by admins (site_settings_write), like careers_enabled.
alter table public.site_settings
  add column if not exists blog_enabled boolean not null default true;

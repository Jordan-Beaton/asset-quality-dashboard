-- Standard access: default permissions for everyone who has not been set up individually.
-- Creates the "Standard User" role and makes it the default for new People records.
-- Additive and safe to run more than once. It does NOT change anyone's access: people only move onto the role when
-- an Admin presses Apply in Admin > Users & Access > Standard access (after a preview), or when they are added from now on.
--
--   Quality, Management of Change, Lessons Learnt, Project Management (these follow Quality): Full
--   HSE Management: Full          Action Management: Full
--   Document Control: Read (view only)
--   Asset, Risk, Management Review, People, Admin: None

insert into public.ims_roles
  (role_name, description, quality_access, hse_access, asset_access, risk_access, document_access, action_access, people_access, management_review_access, admin_access)
values
  ('Standard User', 'Default access for staff who have not been set up individually.', 'Full', 'Full', 'None', 'None', 'Read', 'Full', 'None', 'None', 'None')
on conflict (role_name) do update set
  description = excluded.description,
  quality_access = excluded.quality_access,
  hse_access = excluded.hse_access,
  asset_access = excluded.asset_access,
  risk_access = excluded.risk_access,
  document_access = excluded.document_access,
  action_access = excluded.action_access,
  people_access = excluded.people_access,
  management_review_access = excluded.management_review_access,
  admin_access = excluded.admin_access;

-- People added from now on start on the Standard User role instead of Viewer.
alter table public.people alter column system_role set default 'Standard User';

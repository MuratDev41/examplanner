-- Update existing TEACHER roles to INSTRUCTOR before removing the enum value
UPDATE "User" SET role = 'INSTRUCTOR' WHERE role = 'TEACHER';

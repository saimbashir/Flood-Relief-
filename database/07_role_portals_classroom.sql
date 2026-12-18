-- Portal role values are part of 01_schema_classroom.sql, so no ALTER statements are needed here.
USE FloodRelief360_Classroom;
GO
SELECT role, COUNT(*) AS user_count
FROM Users
GROUP BY role
ORDER BY role;
GO
SELECT role, COUNT(*) AS family_link_count
FROM Family_Users
GROUP BY role
ORDER BY role;
GO
SELECT name AS check_constraint
FROM sys.check_constraints
WHERE parent_object_id = OBJECT_ID('Users')
   OR parent_object_id = OBJECT_ID('Family_Users')
   OR parent_object_id = OBJECT_ID('Allocation_Users')
   OR parent_object_id = OBJECT_ID('Aid_Requests')
ORDER BY name;
GO

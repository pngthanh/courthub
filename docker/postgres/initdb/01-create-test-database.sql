-- Runs once, when the PostgreSQL container initialises an empty data volume
-- (files in /docker-entrypoint-initdb.d are ignored when the volume already holds data).
--
-- Creates the database used by the API end-to-end tests, named after POSTGRES_DB with a
-- "_test" suffix (courthub -> courthub_test), owned by POSTGRES_USER. The tests refuse to run
-- against any database whose name does not end with "_test" (apps/api/test/support).

\getenv app_database POSTGRES_DB
\set test_database :app_database '_test'
CREATE DATABASE :"test_database";

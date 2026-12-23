# Undoing a migration

Every migration from 0009 on has a matching `*.down.sql` here. They are never run
automatically. To undo the newest migration: redeploy the previous app version first, run the
down file against the database, then delete that migration's row from
`drizzle.__drizzle_migrations`. Neon also keeps point-in-time history, so the database can be
restored to a moment before a deploy from the Neon dashboard.

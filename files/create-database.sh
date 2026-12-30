#!/bin/sh
# Create a login and a database that it owns, or bring both up to date. Never drops anything.
# Usage: create-database.sh NAME ADMIN_DIR VERIFIER_FILE
#   ADMIN_DIR      holds `url`, the connection string of a user with CREATEDB and CREATEROLE,
#                  and perhaps `ca.crt`, against which the server is then verified
#   VERIFIER_FILE  the password's SCRAM verifier; the server and its logs never see the password
set -eu
name=$1
url=$(cat "$2/url")
if [ -s "$2/ca.crt" ]; then
  case $url in *\?*) separator='&' ;; *) separator='?' ;; esac
  url="$url${separator}sslmode=verify-full&sslrootcert=$2/ca.crt"
fi
verifier=$(cat "$3")

sql() {
  psql --no-psqlrc --no-password --quiet --tuples-only --no-align \
    -v ON_ERROR_STOP=1 -v VERBOSITY=terse -v name="$name" -v verifier="$verifier" -d "$url"
}

# A new Pod can start before its network rules do.
attempt=0
until pg_isready --quiet -d "$url" || [ $((attempt += 1)) -ge 30 ]; do sleep 2; done

taken=$(sql <<'SQL'
SELECT :'name' = current_user
  OR EXISTS (SELECT FROM pg_database WHERE datname = :'name' AND pg_get_userbyid(datdba) <> :'name');
SQL
)
if [ "$taken" = t ]; then
  echo "$name: this is the admin user, or a database that belongs to somebody else" >&2
  exit 1
fi

# Only a member of a role may create a database for it, and only its owner may close the database.
sql <<'SQL'
SET client_min_messages = warning;
SELECT format('CREATE ROLE %I', :'name') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'name') \gexec
ALTER ROLE :"name" LOGIN PASSWORD :'verifier';
GRANT :"name" TO CURRENT_USER;
SELECT format('CREATE DATABASE %I OWNER %I', :'name', :'name')
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'name') \gexec
SET ROLE :"name";
REVOKE CONNECT ON DATABASE :"name" FROM PUBLIC;
SQL
echo "Database $name is ready."

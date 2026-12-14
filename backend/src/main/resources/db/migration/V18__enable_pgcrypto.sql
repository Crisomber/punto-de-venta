-- El backend en Cloudflare Workers calcula y verifica los hashes bcrypt de PIN y contrasena
-- en Postgres con crypt()/gen_salt('bf'). En Supabase ya viene instalada (esquema extensions).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

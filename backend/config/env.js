import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Read backend/.env no matter which folder the process was started from.
// dotenv never overrides variables that already exist, so a real deployment
// environment (Docker, Render, etc.) always wins over the file.
const here = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(here, '..', '.env') });

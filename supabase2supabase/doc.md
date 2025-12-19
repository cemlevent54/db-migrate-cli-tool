## Project Usage Guide (Supabase → Supabase Migration Tools)

This document explains what each command script in the project does and how to use it. For each command, you will find the purpose, usage, and example invocations. Before running commands, ensure your `.env` variables are set correctly.

### Environment and Setup
- **Requirements**: Node.js 18+, npm
- **Install**:
```bash
npm install
```
### **Environment Variables** (expected in `.env`):
```bash
# Source Supabase PostgreSQL Database
SOURCE_DATABASE_URL=postgresql://user:password@host:port/database
SOURCE_SSL=false

# Destination Supabase PostgreSQL Database
DESTINATION_DATABASE_URL=postgresql://user:password@host:port/database
DEST_SSL=false

# Server Configuration
PORT=3000
```

## Commands and Scripts

### `index.js` — Simple HTTP server and DB status
- **Purpose**: Exposes Source and Destination Supabase status as JSON via an HTTP endpoint.
- **Usage**: Ensure `PORT` is defined.
```bash
node index.js
# Example: node index.js
```

### `dbinfo.js` — Database info and table-name comparison
- **Purpose**: Lists Source and Destination Supabase connection states, table counts, and table-name differences across DBs.
```bash
npm run dbinfo
# Example: npm run dbinfo
```

### `tables.js` — List tables (Source and Destination)
- **Purpose**: Lists tables from both databases; optional search.
```bash
npm run tables                # all tables
npm run tables user           # tables whose name contains "user"
# Example: npm run tables user
```

### `compare.js` — Source ↔ Destination row-count comparison
- **Purpose**: Compares row counts of common tables; supports single table or all.
```bash
npm run compare               # all common tables
npm run compare products      # single table
# Example: npm run compare products
```

### `migrate.js` — Source → Destination data migration (single table)
- **Purpose**: Migrates one table from Source to Destination. Target table must exist.
```bash
npm run migrate <source_table> <destination_table>
# Example: npm run migrate products products
```

### `migrateordered.js` — Source → Destination ordered migration (respects foreign keys)
- **Purpose**: Migrates tables in dependency order based on foreign key relationships. This ensures parent tables are migrated before child tables, preventing foreign key constraint violations.
```bash
npm run migrateordered                    # migrate all tables in dependency order
npm run migrateordered table1 table2     # migrate specific tables in dependency order
# Example: npm run migrateordered services appointments
# Example: npm run migrateordered
```

### `transferdatas.js` — Source → Destination (single table, can auto-create)
- **Purpose**: Transfers one table from Source to Destination. If the target table is missing, creates it from source structure.
```bash
npm run transferdataandtables <source_table> <destination_table>
# Example: npm run transferdataandtables products products_copy
```

### `transfertableswitharray.js` — Batch Source → Destination transfer (array or JSON)
- **Purpose**: Transfers multiple tables in bulk. If a destination table is missing, it is auto-created; if it already exists, process halts for safety.
```bash
npm run transfertableswitharray                  # uses mappings inside the script
npm run transfertableswitharray ./tables.json    # uses mappings from JSON
# JSON formats: [{"source":"products","destination":"products_archive"}] or [["products","products_archive"]]
# Example: npm run transfertableswitharray ./tables.json
```

### `checksourceanddestination.js` — Source vs Destination row-count comparison
- **Purpose**: Compares row counts between two Supabase databases by matching table names.
```bash
npm run checksourceanddestination          # all tables
npm run checksourceanddestination users    # single table
# Example: npm run checksourceanddestination users
```

### `checkSourceandDestinationTableInformations.js` — Compare two tables (structure + row counts)
- **Purpose**: For a source and destination table, checks existence, row counts, and type/nullable differences.
```bash
npm run checksourceanddes <source_table> <destination_table>
# Example: npm run checksourceanddes users users_new
```

### `destinationselectstar.js` — SELECT * preview on Destination
- **Purpose**: Fetches and prints a limited number of rows from a destination table.
```bash
npm run selectstar <destination_table> [limit]
# Example: npm run selectstar users 50
```

### `destinationTruncate.js` — Truncate a Destination table
- **Purpose**: Empties a table in Destination Supabase.
```bash
npm run destinationtruncate <destination_table>
# Example: npm run destinationtruncate users
```

### `truncate.js` — Truncate Source table(s) with confirmation
- **Purpose**: Deletes rows (DELETE) from all or specific tables in Source Supabase. Asks for interactive confirmation.
```bash
npm run truncate                 # lists all tables and truncates after confirmation
npm run truncate users logs      # truncates specific tables (with confirmation)
# Example: npm run truncate users logs
```

### `connectDestination.js` — Destination connection test
- **Purpose**: Connects to Destination Supabase, runs test queries, and prints summaries.
```bash
npm run testdestination
# Example: npm run testdestination
```

### `checkoriginalsourceanddestination.js` — Source table ↔ Destination table row-count comparison
- **Purpose**: Compares a Source table with the same-named Destination table. Supports single or all tables.
```bash
npm run checkoriginalsourceanddestination              # all tables
npm run checkoriginalsourceanddestination products     # single table
# Example: npm run checkoriginalsourceanddestination products
```

### `addpk.js` — Add PK on Destination (based on Source PK definition)
- **Purpose**: Adds PRIMARY KEYs on destination tables that have PKs in Source. Supports single table or all.
```bash
# Add PKs for all tables
npm run addpk

# Add PK for a specific table
npm run addpk <table>
# Example: npm run addpk products
```

### `addindex.js` — Add Index on Destination table
- **Purpose**: Creates an index on specified columns of a destination table.
```bash
npm run addindex <table> [col1] [col2] [...]
# Example: npm run addindex products name
# Example: npm run addindex users email username
```

### `addrls.js` — Add RLS (Row Level Security) Policy on Destination table
- **Purpose**: Enables RLS and adds a policy to a destination table. Supabase-specific feature.
```bash
npm run addrls <table> [policy_name] [policy_type]
# Example: npm run addrls products
# Example: npm run addrls users user_policy SELECT
# Policy Types: ALL, SELECT, INSERT, UPDATE, DELETE
```

### `syncrls.js` — Sync RLS Policies from Source to Destination
- **Purpose**: Finds all RLS policies in Source database, compares with Destination, and adds missing policies to Destination. This ensures RLS policies are migrated along with data.
```bash
npm run syncrls                    # sync all RLS policies from all tables
npm run syncrls <table>            # sync RLS policies for a specific table
# Example: npm run syncrls products
# Example: npm run syncrls
```

## Notes and Tips
- Connection strings: Use PostgreSQL connection string format for `SOURCE_DATABASE_URL` and `DESTINATION_DATABASE_URL`.
- Table names: PostgreSQL is case-sensitive; use lowercase table names for consistency.
- For large data transfers, `transfertableswitharray.js` is more efficient and verbose; it prints approximate data size and progress.
- RLS (Row Level Security): Supabase-specific feature. Use `addrls.js` to enable RLS policies on tables.
- Primary Keys: Use `addpk.js` to add primary keys from Source to Destination tables.
- Indexes: Use `addindex.js` to create indexes on destination tables for better query performance.


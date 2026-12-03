# Explicit, repeatable HCP import; existing PostGIS tables are not modified.
import os
import psycopg
from psycopg.types.json import Jsonb
from backend.app.impact_routes import matched_reference

def main():
    rows,digest=matched_reference()
    with psycopg.connect(os.environ['DATABASE_URL'],connect_timeout=5) as con:
        with con.cursor() as cur:
            cur.execute('SELECT iso FROM public.communes')
            codes=[r[0] for r in cur.fetchall()]
            if len(codes)!=11 or set(codes)!={p['commune_code'] for p in rows}:
                raise RuntimeError('PostGIS commune identities do not match HCP reference')
            cur.execute('''CREATE TABLE IF NOT EXISTS public.terralert_hcp_profiles (
                commune_code text PRIMARY KEY, hcp_code text UNIQUE NOT NULL,
                payload jsonb NOT NULL, source_digest text NOT NULL)''')
            cur.executemany('''INSERT INTO public.terralert_hcp_profiles (commune_code,hcp_code,payload,source_digest)
                VALUES (%s,%s,%s,%s) ON CONFLICT(commune_code) DO UPDATE SET hcp_code=excluded.hcp_code,
                payload=excluded.payload,source_digest=excluded.source_digest''',[(p['commune_code'],p['hcp_code'],Jsonb(p),digest) for p in rows])
            cur.execute('''CREATE OR REPLACE VIEW public.terralert_hcp_commune_view AS
                SELECT h.commune_code,h.hcp_code,h.payload,h.source_digest,c.geom
                FROM public.terralert_hcp_profiles h JOIN public.communes c ON c.iso=h.commune_code''')
            cur.execute('SELECT count(*) FROM public.terralert_hcp_commune_view WHERE source_digest=%s AND geom IS NOT NULL',(digest,))
            if cur.fetchone()[0]!=11: raise RuntimeError('Incomplete HCP geometry join')
    print('PostGIS HCP snapshot imported and verified: 11/11')
if __name__=='__main__': main()

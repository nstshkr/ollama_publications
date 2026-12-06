"""Run locally as database administrator, only after registering the intended owner."""
import argparse
from contextlib import closing
from app import posts_db
p=argparse.ArgumentParser(description=__doc__); p.add_argument('email'); p.add_argument('--apply',action='store_true'); args=p.parse_args()
with closing(posts_db()) as db, db:
    user=db.execute('SELECT id FROM users WHERE email=?',(args.email.strip().lower(),)).fetchone()
    if not user: p.error('Register the target account first.')
    count=db.execute('SELECT count(*) FROM posts WHERE owner_id IS NULL').fetchone()[0]
    print(f'Legacy posts: {count}. Target: {args.email}')
    if args.apply:
        db.execute('UPDATE posts SET owner_id=? WHERE owner_id IS NULL',(user['id'],)); print('Assigned.')
    else: print('Preview only. Add --apply to assign all unowned posts.')

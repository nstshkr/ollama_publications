"""Account and workspace endpoints. Password hashes and session tokens never reach JS."""
import base64, hashlib, hmac, json, os, re, secrets, time, smtplib
from contextlib import closing
from datetime import timedelta
from email.message import EmailMessage
from pathlib import Path
from flask import g, session, request, jsonify, redirect, render_template, url_for
from werkzeug.security import generate_password_hash, check_password_hash

KEYS = {'my_notes','my_folders','my_reminders','article_ratings'}
ICONS = {'bi-person-fill','bi-book','bi-robot','bi-cpu','bi-lightbulb','bi-mortarboard'}

def configure(app, db_factory):
    secret = os.getenv('FLASK_SECRET_KEY')
    if not secret:
        path = Path(app.root_path) / '.session_key'
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w') as f: f.write(secrets.token_hex(32))
        except FileExistsError: pass
        secret = path.read_text().strip()
        if not secret: raise RuntimeError('Empty .session_key; configure FLASK_SECRET_KEY')
    app.config.update(SECRET_KEY=secret, SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
                      SESSION_COOKIE_SECURE=os.getenv('SESSION_COOKIE_SECURE','0')=='1', PERMANENT_SESSION_LIFETIME=timedelta(days=7))
    def db():
        conn = db_factory()
        conn.executescript('''CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, username TEXT NOT NULL, password_hash TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT 'bi-person-fill', session_version INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS user_workspace(user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(user_id,key));
        CREATE TABLE IF NOT EXISTS auth_attempts(key TEXT PRIMARY KEY, count INTEGER NOT NULL, started INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS password_resets(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);''')
        return conn
    def limited(key, limit=10, period=900):
        now=int(time.time())
        with closing(db()) as c, c:
            c.execute('BEGIN IMMEDIATE')
            c.execute('DELETE FROM auth_attempts WHERE started < ?', (now-86400,))
            row=c.execute('SELECT count,started FROM auth_attempts WHERE key=?',(key,)).fetchone()
            if row and row['started']>now-period:
                if row['count']>=limit: return True
                c.execute('UPDATE auth_attempts SET count=count+1 WHERE key=?',(key,))
            else: c.execute('INSERT OR REPLACE INTO auth_attempts VALUES(?,1,?)',(key,now))
        return False
    def public(row):
        if not row: return None
        return {k:row[k] for k in ('id','email','username','avatar')} | {'isCustomAvatar':row['avatar'].startswith('data:')}
    def sign_in(row):
        session.clear(); session.permanent=True; session['uid']=row['id']; session['version']=row['session_version']; session['csrf']=secrets.token_urlsafe(32)
    def err(message, status=400): return jsonify(error=message),status
    def payload():
        data=request.get_json(silent=True)
        return data if isinstance(data,dict) else {}
    def password_ok(p): return isinstance(p,str) and 8<=len(p)<=128
    def email_ok(e): return isinstance(e,str) and len(e)<=254 and re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',e)
    @app.before_request
    def account_guard():
        g.user=None
        if session.get('uid'):
            with closing(db()) as c: row=c.execute('SELECT * FROM users WHERE id=?',(session['uid'],)).fetchone()
            if row and row['session_version']==session.get('version'): g.user=public(row)
            else: session.clear()
        if request.endpoint=='static': return
        if 'csrf' not in session: session['csrf']=secrets.token_urlsafe(32)
        if request.endpoint is not None and request.method not in ('GET','HEAD','OPTIONS'):
            token=request.headers.get('X-CSRF-Token','')
            if not hmac.compare_digest(token,session['csrf']): return err('Обновите страницу и повторите действие',403)
        private = request.path in ('/notes','/reminders','/posts') or request.path.startswith(('/api/posts','/api/workspace','/api/profile','/api/images'))
        # Public attachment GET is checked separately by its owner/publication status.
        if request.method=='GET' and request.endpoint=='post_file': private=False
        if private and not g.user:
            return err('Войдите в аккаунт',401) if request.path.startswith('/api/') else redirect(url_for('login'))
    @app.after_request
    def private_cache(response):
        if g.get('user') or request.path=='/login' or request.path.startswith('/api/auth'):
            response.headers['Cache-Control']='no-store'
        response.headers.setdefault('Referrer-Policy','no-referrer')
        return response
    @app.context_processor
    def account_context():
        workspace={}
        if g.get('user') and (request.path in ('/notes','/reminders') or request.path.startswith('/article/')):
            with closing(db()) as c:
                workspace={r['key']:json.loads(r['value']) for r in c.execute('SELECT key,value FROM user_workspace WHERE user_id=?',(g.user['id'],))}
        return dict(current_user=g.get('user'),csrf_token=session.get('csrf',''),workspace=workspace,reset_enabled=bool(os.getenv('SMTP_HOST') and os.getenv('PUBLIC_BASE_URL') and os.getenv('SMTP_FROM')))
    @app.post('/api/auth/register')
    def register():
        data=payload(); email=str(data.get('email','')).strip().lower(); name=str(data.get('username','')).strip(); password=data.get('password')
        if limited('register:'+str(request.remote_addr),10): return err('Слишком много попыток. Попробуйте позже.',429)
        if not email_ok(email) or not 1<=len(name)<=80 or not password_ok(password): return err('Укажите имя, корректный email и пароль от 8 до 128 символов')
        with closing(db()) as c, c:
            try:
                cur=c.execute('INSERT INTO users(email,username,password_hash) VALUES(?,?,?)',(email,name,generate_password_hash(password)))
            except __import__('sqlite3').IntegrityError: return err('Этот email уже зарегистрирован',409)
            row=c.execute('SELECT * FROM users WHERE id=?',(cur.lastrowid,)).fetchone()
        sign_in(row); return jsonify(ok=True),201
    @app.post('/api/auth/login')
    def authenticate():
        data=payload(); email=str(data.get('email','')).strip().lower(); p=data.get('password')
        if limited('login:'+str(request.remote_addr),30) or limited('account:'+email[:254],10): return err('Слишком много попыток. Попробуйте позже.',429)
        if not password_ok(p): return err('Неверный email или пароль',401)
        with closing(db()) as c: row=c.execute('SELECT * FROM users WHERE email=?',(email,)).fetchone()
        if not row or not check_password_hash(row['password_hash'],p): return err('Неверный email или пароль',401)
        sign_in(row); return jsonify(ok=True)
    @app.post('/api/auth/logout')
    def logout():
        session.clear(); return jsonify(ok=True)
    @app.route('/api/profile',methods=['GET','PATCH'])
    def profile():
        if request.method=='PATCH':
            data=payload(); name=str(data.get('username','')).strip(); avatar=data.get('avatar','bi-person-fill')
            if not 1<=len(name)<=80 or not isinstance(avatar,str): return err('Некорректный профиль')
            if avatar not in ICONS:
                try:
                    prefix,encoded=avatar.split(',',1); raw=base64.b64decode(encoded,validate=True)
                    signatures={'data:image/png;base64':b'\x89PNG\r\n\x1a\n','data:image/jpeg;base64':b'\xff\xd8\xff','data:image/gif;base64':b'GIF8'}
                    if not raw or len(raw)>500*1024 or prefix not in signatures or not raw.startswith(signatures[prefix]): raise ValueError()
                except Exception: return err('Допустимы PNG, JPEG, GIF до 500 КБ')
            with closing(db()) as c,c: c.execute('UPDATE users SET username=?,avatar=? WHERE id=?',(name,avatar,g.user['id']))
        with closing(db()) as c: row=c.execute('SELECT * FROM users WHERE id=?',(g.user['id'],)).fetchone()
        return jsonify(user=public(row))
    @app.put('/api/workspace/<key>')
    def save_workspace(key):
        if key not in KEYS: return err('Неизвестный раздел',404)
        value=request.get_json(silent=True)
        if not isinstance(value,list if key!='article_ratings' else dict): return err('Некорректные данные')
        raw=json.dumps(value,ensure_ascii=False)
        if len(raw)>2_000_000: return err('Превышен размер раздела',413)
        # IDs are interpolated into legacy UI handlers, so enforce numeric IDs and known colors.
        if key in ('my_notes','my_folders'):
            for item in value:
                if not isinstance(item,dict) or type(item.get('id')) is not int: return err('Некорректный идентификатор')
                if key=='my_notes' and (not isinstance(item.get('text'),str) or item.get('color') not in ('bg-white','bg-warning-subtle','bg-success-subtle','bg-info-subtle','bg-danger-subtle','bg-primary-subtle','bg-light','bg-secondary-subtle','bg-warning','bg-success','bg-info','bg-danger','bg-primary')): return err('Некорректная заметка')
                if key=='my_folders' and not isinstance(item.get('name'),str): return err('Некорректная папка')
        if key=='my_reminders':
            for item in value:
                if not isinstance(item,dict) or not isinstance(item.get('text'),str) or not isinstance(item.get('time'),str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}',item['time']): return err('Некорректное напоминание')
                try: __import__('datetime').datetime.fromisoformat(item['time'])
                except ValueError: return err('Некорректная дата')
        with closing(db()) as c,c: c.execute('INSERT OR REPLACE INTO user_workspace VALUES(?,?,?)',(g.user['id'],key,raw))
        return jsonify(ok=True)
    @app.post('/api/auth/reset/request')
    def reset_request():
        if not (os.getenv('SMTP_HOST') and os.getenv('PUBLIC_BASE_URL') and os.getenv('SMTP_FROM')): return err('Восстановление по почте не настроено',503)
        if limited('reset:'+str(request.remote_addr),5): return err('Попробуйте позже',429)
        email=str(payload().get('email','')).strip().lower()
        with closing(db()) as c,c:
            row=c.execute('SELECT id FROM users WHERE email=?',(email,)).fetchone()
            if row:
                token=secrets.token_urlsafe(32); digest=hashlib.sha256(token.encode()).hexdigest()
                c.execute('DELETE FROM password_resets WHERE user_id=? OR expires<?',(row['id'],int(time.time())))
                c.execute('INSERT INTO password_resets VALUES(?,?,?)',(digest,row['id'],int(time.time())+1800))
        if row:
            msg=EmailMessage(); msg['From']=os.environ['SMTP_FROM']; msg['To']=email; msg['Subject']='Ollama Pub — восстановление пароля'
            msg.set_content('Ссылка действует 30 минут: '+os.environ['PUBLIC_BASE_URL'].rstrip('/')+'/login?reset='+token)
            try:
                with smtplib.SMTP(os.environ['SMTP_HOST'],int(os.getenv('SMTP_PORT','587')),timeout=15) as smtp:
                    smtp.starttls()
                    if os.getenv('SMTP_USER'): smtp.login(os.environ['SMTP_USER'],os.environ['SMTP_PASSWORD'])
                    smtp.send_message(msg)
            except Exception: app.logger.exception('Password reset mail failed')
        return jsonify(ok=True)
    @app.post('/api/auth/reset/confirm')
    def reset_confirm():
        data=payload(); token=data.get('token'); p=data.get('password')
        if not isinstance(token,str) or len(token)>200 or not password_ok(p): return err('Некорректная ссылка или пароль')
        digest=hashlib.sha256(token.encode()).hexdigest()
        with closing(db()) as c,c:
            c.execute('BEGIN IMMEDIATE'); row=c.execute('SELECT * FROM password_resets WHERE token_hash=? AND expires>?',(digest,int(time.time()))).fetchone()
            if not row: return err('Ссылка недействительна или просрочена')
            c.execute('UPDATE users SET password_hash=?,session_version=session_version+1 WHERE id=?',(generate_password_hash(p),row['user_id']))
            c.execute('DELETE FROM password_resets WHERE user_id=?',(row['user_id'],))
        session.clear(); return jsonify(ok=True)
    return db

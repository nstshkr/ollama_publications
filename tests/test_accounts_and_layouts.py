import io, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import app
from illustrations import signer

class AccountsAndLayouts(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'DB_PATH':str(Path(self.tmp.name)/'test.db')})
        self.env.start(); self.a=app.app.test_client(); self.b=app.app.test_client()
    def tearDown(self): self.env.stop(); self.tmp.cleanup()
    def call(self,c,method,url,**kwargs):
        with c.session_transaction() as s: token=s.get('csrf','')
        return c.open(url,method=method,headers={'X-CSRF-Token':token},**kwargs)
    def register(self,c,email):
        c.get('/login')
        return self.call(c,'POST','/api/auth/register',json={'username':'Tester','email':email,'password':'password-12345'})
    def test_auth_and_isolation(self):
        self.assertEqual(self.a.get('/api/posts').status_code,401)
        self.assertEqual(self.a.get('/notes').status_code,302)
        self.assertEqual(self.register(self.a,'a@example.org').status_code,201)
        self.assertEqual(self.register(self.b,'A@example.org').status_code,409)
        self.assertEqual(self.register(self.b,'b@example.org').status_code,201)
        self.assertEqual(self.a.post('/api/posts',json={'title':'x','content':'y'}).status_code,403)
        created=self.call(self.a,'POST','/api/posts',json={'title':'A','content':'Private','layout':'left'})
        self.assertEqual(created.status_code,201); p=created.json['id']
        self.assertEqual(self.b.get('/api/posts').json['items'],[])
        self.assertEqual(self.call(self.b,'DELETE',f'/api/posts/{p}').status_code,404)
        self.assertEqual(self.call(self.b,'POST',f'/api/posts/{p}/publish').status_code,404)
        self.assertEqual(self.call(self.b,'PATCH',f'/api/posts/{p}',data={'title':'x','content':'y'}).status_code,404)
        self.assertEqual(self.call(self.a,'PATCH',f'/api/posts/{p}',data={'title':'A','content':'Private','files':(io.BytesIO(b'private'),'private.txt')}).status_code,200)
        f=self.a.get('/api/posts').json['items'][0]['attachments'][0]['url']
        self.assertEqual(self.b.get(f).status_code,404)
        self.assertEqual(self.call(self.a,'PUT','/api/workspace/my_notes',json=[{'id':123,'text':'SECRET_A','color':'bg-white'}]).status_code,200)
        self.assertNotIn('SECRET_A',self.b.get('/notes').get_data(as_text=True))
        self.assertIn('SECRET_A',self.a.get('/notes').get_data(as_text=True))
        self.assertEqual(self.call(self.a,'POST',f'/api/posts/{p}/publish').status_code,200)
        self.assertEqual(self.b.get(f).status_code,200)
        self.assertEqual(self.b.get(f'/publication/{p}').status_code,200)
        self.assertEqual(self.call(self.a,'POST','/api/auth/logout').status_code,200)
        self.a.get('/login')
        self.assertEqual(self.call(self.a,'POST','/api/auth/login',json={'email':'a@example.org','password':'wrongpassword'}).status_code,401)
        self.assertEqual(self.call(self.a,'POST','/api/auth/login',json={'email':'A@example.org','password':'password-12345'}).status_code,200)
        self.assertEqual(len(self.a.get('/api/posts').json['items']),1)
    def test_layout_and_signed_image(self):
        self.register(self.a,'a@example.org'); self.register(self.b,'b@example.org')
        with self.a.session_transaction() as s: uid=s['uid']
        image={'url':'https://upload.wikimedia.org/example.png','source':'https://commons.wikimedia.org/wiki/File:Example.png','title':'Example','author':'Author','license':'CC BY 4.0','license_url':'https://creativecommons.org/licenses/by/4.0/'}
        with app.app.app_context(): token=signer().dumps({'uid':uid,'image':image})
        data={'title':'Example','content':'First paragraph.\n\nSecond paragraph.','layout':'middle','image_token':token,'publish':True}
        self.assertEqual(self.call(self.b,'POST','/api/posts',json=data).status_code,400)
        result=self.call(self.a,'POST','/api/posts',json=data); self.assertEqual(result.status_code,201)
        p=result.json['id']; html=self.a.get(f'/publication/{p}').get_data(as_text=True)
        self.assertIn('layout-middle',html); self.assertIn(image['url'],html); self.assertIn('CC BY 4.0',html)
        self.assertLess(html.index('First paragraph.'),html.index(image['url'])); self.assertLess(html.index(image['url']),html.index('Second paragraph.'))
        self.assertEqual(self.call(self.a,'PATCH',f'/api/posts/{p}',data={'title':'Example','content':'Text','layout':'right','image_token':'invalid'}).status_code,400)
        self.assertEqual(self.a.get('/api/posts').json['items'][0]['layout'],'middle')
        self.assertEqual(self.call(self.a,'PATCH',f'/api/posts/{p}',data={'title':'Example','content':'Text','layout':'right'}).status_code,200)
        self.assertEqual(self.a.get('/api/posts').json['items'][0]['image'],image)
    def test_image_suggestion_uses_entire_text(self):
        self.register(self.a,'a@example.org')
        with patch('app.suggest',return_value=[]) as suggest:
            r=self.call(self.a,'POST','/api/images/suggest',json={'title':'Title','content':'First part\nLast part'})
            self.assertEqual(r.status_code,200)
            self.assertEqual(suggest.call_args.args[0],'Title\nFirst part\nLast part')

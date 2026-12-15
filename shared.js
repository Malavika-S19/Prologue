(() => {
  const API = 'http://127.0.0.1:3000/api';
  const $ = (s, r=document) => r.querySelector(s);
  const setStatus = (node, message, error=false) => { if(node){node.textContent=message;node.dataset.state=error?'error':'success';} };
  async function api(path, options={}) {
    const response = await fetch(`${API}${path}`, {credentials:'include', headers:{'Content-Type':'application/json', ...(options.headers||{})}, ...options});
    const data = await response.json().catch(()=>({message:'Unexpected server response'}));
    if(!response.ok) throw new Error(data.message || 'Request failed');
    return data;
  }
  // Home daily thought
  const homeThought = $('#homeThoughtText');
  if(homeThought){ api('/thoughts/today').then(d=>{homeThought.textContent=d.thought.text;$('#homeThoughtAuthor').textContent='— '+(d.thought.author||'Unknown author');}).catch(()=>{}); }
  // Registration
  const register = $('#registerForm');
  register?.addEventListener('submit', async e=>{
    e.preventDefault(); const f=new FormData(register); const status=$('#registerStatus');
    if(f.get('password')!==f.get('confirmPassword')) return setStatus(status,'Passwords do not match.',true);
    try { const result=await api('/auth/register',{method:'POST',body:JSON.stringify({fullName:f.get('fullName'),username:f.get('username'),email:f.get('email'),password:f.get('password'),yearOfStudy:f.get('yearOfStudy'),branch:f.get('branch'),bio:f.get('bio'),preferredGenres:f.get('genres')})}); setStatus(status,result.message+' You can now sign in.'); register.reset(); }
    catch(err){setStatus(status,err.message,true);}
  });
  // Login
  const login=$('#loginForm'); login?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(login);try{await api('/auth/login',{method:'POST',body:JSON.stringify({identity:f.get('identity'),password:f.get('password')})});location.href='profile.html';}catch(err){setStatus($('#loginStatus'),err.message,true);}});
  // Profile
  const profileForm=$('#profileForm');
  async function loadProfile(){if(!profileForm)return;try{const d=await api('/auth/me');const u=d.user;$('#profileName').textContent=u.fullName;$('#profileUsername').textContent='@'+u.username;$('#profileAvatar').textContent=(u.fullName||'P').charAt(0).toUpperCase();profileForm.elements.username.value=u.username||'';profileForm.elements.profilePicture.value=u.profilePicture||'';profileForm.elements.bio.value=u.bio||'';profileForm.elements.preferredGenres.value=(u.preferredGenres||[]).join(', ');profileForm.elements.isPrivate.checked=!!u.isPrivate;}catch(e){setStatus($('#profileStatus'),'Please sign in to view and edit your profile.',true);}}
  loadProfile(); profileForm?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(profileForm);try{const d=await api('/profiles/me',{method:'PATCH',body:JSON.stringify({username:f.get('username'),profilePicture:f.get('profilePicture'),bio:f.get('bio'),preferredGenres:f.get('preferredGenres'),isPrivate:profileForm.elements.isPrivate.checked})});setStatus($('#profileStatus'),d.message);}catch(err){setStatus($('#profileStatus'),err.message,true);}});
  $('#logoutButton')?.addEventListener('click',async()=>{try{await api('/auth/logout',{method:'POST'});}finally{location.href='index.html';}});
  // Daily thought page
  const thoughtText=$('#thoughtText'); let currentThought=null;
  async function loadThoughts(){if(!thoughtText)return;try{const [today,archive]=await Promise.all([api('/thoughts/today'),api('/thoughts')]);currentThought=today.thought;thoughtText.textContent=currentThought.text;$('#thoughtAuthor').textContent='— '+(currentThought.author||'Unknown author');$('#thoughtArchive').innerHTML=archive.thoughts.map(t=>`<article class="community-card"><p class="eyebrow">${new Date(t.publishDate).toLocaleDateString()}</p><h3>“${escapeText(t.text)}”</h3><p>— ${escapeText(t.author||'Unknown author')}</p></article>`).join('')||'<p>No archived thoughts yet.</p>'; }catch(e){setStatus($('#thoughtStatus'),'Thoughts will load when the backend and database are running.',true);}}
  function escapeText(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  loadThoughts();
  $('#saveThought')?.addEventListener('click',async()=>{if(!currentThought)return;try{await api(`/thoughts/${currentThought.id}/favorite`,{method:'POST'});setStatus($('#thoughtStatus'),'Saved to your favourites.');}catch(e){setStatus($('#thoughtStatus'),'Sign in to save this thought.',true);}});
  $('#shareThought')?.addEventListener('click',async()=>{if(!currentThought)return;const share={title:'PROLOGUE · Daily Thought',text:`“${currentThought.text}” — ${currentThought.author||'PROLOGUE'}`,url:location.href};try{if(navigator.share)await navigator.share(share);else{await navigator.clipboard.writeText(share.text+' '+share.url);setStatus($('#thoughtStatus'),'Thought copied to clipboard.');}}catch(e){}});
  // Literary calendar
  const calendar=$('#calendarEvents'); if(calendar){$('#calendarYear').textContent=new Date().getFullYear();api('/calendar').then(d=>{calendar.innerHTML=d.events.map(ev=>`<article class="community-card"><p class="eyebrow">${new Date(ev.eventDate).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'})}</p><h3>${escapeText(ev.title)}</h3><p>${escapeText(ev.description||'')}</p><small>${escapeText(ev.eventType||'Literary date')}</small></article>`).join('')||'<p>No upcoming dates have been added yet.</p>';}).catch(()=>{});}
  // Contact enquiry
  const contact=$('#contactForm');contact?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(contact);try{const d=await api('/contact',{method:'POST',body:JSON.stringify({name:f.get('name'),email:f.get('email'),subject:f.get('subject'),message:f.get('message')})});setStatus($('#contactStatus'),d.message);contact.reset();}catch(err){setStatus($('#contactStatus'),err.message+' (Check that the backend is running.)',true);}});
})();

import { $ } from './dom.js';

/** Fixture history is inspectable separately and is only applied by an explicit button. */
export function createPersonaPanel({ room, record, getCurrent }) {
  let profile = null, active = null, generation = 0;
  const select = $('persona-select'), scenario = $('persona-context');
  const status = message => { $('persona-status').textContent = message; };
  const node = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
  async function request(path, options) {
    const response = await fetch(`/debug/personas${path}`, { ...options, signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/json' } });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : `HTTP ${response.status}`);
    return result;
  }
  function mark(id) {
    active = id;
    $('persona-active').textContent = id ? `TEST HISTORY · ${id}` : '';
    $('persona-active').hidden = !id;
    $('persona-applied').textContent = id ? `Applied to this room: ${id} · synthetic history` : 'Real history only · no test profile applied';
  }
  async function preview() {
    const token = ++generation;
    try {
      const loaded = select.value ? await request(`/profiles/${encodeURIComponent(select.value)}`) : null;
      if (token !== generation) return;
      profile = loaded;
      const box = $('persona-summary'); box.replaceChildren();
      if (!profile) {
        $('persona-json').textContent = 'No test profile selected'; $('persona-candidates').textContent = '';
        record('historical_profile', { profile: null, appliedProfileId: active, preview: null });
        status(active ? 'Off is selected for preview. Apply to this room to disable the active test history.' : 'Real history only. Choose a test profile to inspect it.');
        return;
      }
      const { counts, movement, layers } = profile.summary;
      box.append(node('p', `${counts.projects} projects · ${counts.recordings} recordings · ${counts.fourCountWindows} four-count windows · ${(counts.observedSeconds / 60).toFixed(1)} observed minutes (synthetic)`));
      const table = node('table', ''); table.className = 'inspect-table';
      const head = node('tr', ''); for (const t of ['Body part', 'Activity', 'Main kind', 'Early → recent']) head.append(node('th', t)); table.append(head);
      for (const [part, share] of Object.entries(movement.bodyShares)) {
        const row = node('tr', '');
        const kind = Object.entries(movement.kindsByPart[part]).sort((a,b)=>b[1]-a[1])[0]?.[0] ?? '—';
        for (const text of [part, `${(100 * share).toFixed(1)}%`, kind, `${(100*(movement.trend.early[part]??0)).toFixed(1)}% → ${(100*(movement.trend.recent[part]??0)).toFixed(1)}%`]) row.append(node('td', text));
        table.append(row);
      }
      const wrap = node('div', ''); wrap.className='inspect-table-wrap'; wrap.append(table); box.append(wrap);
      const layerTable = node('table', ''); layerTable.className='inspect-table';
      const h = node('tr',''); for (const text of ['Layer', 'Audible seconds', 'Explicit focus seconds', 'Control-passing association', 'Support']) h.append(node('th',text)); layerTable.append(h);
      for (const [stem, value] of Object.entries(layers)) {
        const row=node('tr',''); for(const text of [stem,value.audibleSeconds.toFixed(1),value.focusSeconds.toFixed(1),value.associationPassRate===null?'—':`${(100*value.associationPassRate).toFixed(1)}%`,value.support]) row.append(node('td',text)); layerTable.append(row);
      }
      const layerWrap=node('div','');layerWrap.className='inspect-table-wrap';layerWrap.append(layerTable);box.append(layerWrap);
      const current=getCurrent();
      let context={projectUsage:current.usage,layerFocusShares:null,availableLayers:current.layers};
      if(scenario.value==='arms') context={projectUsage:{arm_l:.4,arm_r:.4,leg_l:.1,leg_r:.1},layerFocusShares:{drums:.9,bass:.1,vocals:0,piano:0,guitar:0,synth:0,strings:0,percussion:0},availableLayers:['drums','bass','vocals','piano','guitar','synth','strings','percussion']};
      if(scenario.value==='legs') context={projectUsage:{arm_l:.1,arm_r:.1,leg_l:.4,leg_r:.4},layerFocusShares:{drums:0,bass:0,vocals:.8,piano:.2,guitar:0,synth:0,strings:0,percussion:0},availableLayers:['drums','bass','vocals','piano','guitar','synth','strings','percussion']};
      const result=await request(`/profiles/${encodeURIComponent(loaded.id)}/preview`,{method:'POST',body:JSON.stringify(context)});
      if(token!==generation)return;
      const rows=$('persona-candidates');rows.replaceChildren();
      for(const candidate of result.candidates) rows.append(node('p',`${candidate.kind} · ${candidate.target} · ${candidate.reason}`));
      if(!result.candidates.length) rows.append(node('p','No supported candidate. This is expected for sparse history, unknown current usage, or no preference gap.'));
      if(result.missing.length) rows.append(node('p',`Missing current-project evidence: ${result.missing.join(', ')}. Audible time is not treated as explicit focus.`));
      const payload={profile:loaded,preview:{...result,context,scenario:scenario.value},appliedProfileId:active};
      $('persona-json').textContent=JSON.stringify(payload,null,2);record('historical_profile',payload);
      status('Test data loaded. Preview scenarios do not change the current project or trigger an intervention.');
    } catch(error) { if(token===generation)status(error.message); }
  }
  async function load() {
    try {
      const result=await request('');
      const previous=select.value;select.replaceChildren(new Option('Real history only / Off',''));
      for(const p of result.profiles)select.add(new Option(`${p.title} · ${p.recordings} takes`,p.id));
      let selected=null;
      try{selected=await request(`/rooms/${encodeURIComponent(room)}`);}catch{}
      mark(selected?.profileId??null);
      select.value=previous||active||'';
      if(!result.profiles.length){status('No fixtures yet. Run: python -m app.personalization.seed');return;}
      await preview();
    }catch(error){status(error.message);}
  }
  select.onchange=preview;scenario.onchange=preview;
  $('persona-reload').onclick=load;
  $('persona-apply').onclick=async()=>{
    const button=$('persona-apply');button.disabled=true;
    try {
      const result=await request(`/rooms/${encodeURIComponent(room)}`,{method:'PUT',body:JSON.stringify({profileId:select.value||null})});
      mark(result.profileId);await preview();status(result.profileId?'Synthetic history applied to this room. The display suggestion button can use it; automatic trigger conditions are unchanged.':'Test history disabled. Real records were never modified.');
    }catch(error){status(error.message);}finally{button.disabled=false;}
  };
  return {load,receive(packet){if(packet.historySource)mark(packet.historySource.profileId);}};
}

/** Display the policy's actual audit, not a reconstructed explanation. */
export function renderDecision(root, value) {
  root.replaceChildren();
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  if(!value){root.append(el('p','No content decision yet. Timing and content selection are evaluated separately.'));return;}
  root.append(el('p',`${value.version} · ${value.status} · project ${value.projectId ?? 'unknown'}`));
  root.append(el('p',`Timing: ${(value.triggerReasons??[]).join(', ')} · selected: ${value.selectedKey ?? 'none — evidence needed'}`));
  const table=el('table','');table.className='inspect-table';
  const head=el('tr','');for(const title of ['Candidate','Score','Related to trigger','Reliability','Exploration','History','Music','Responses / recent','Decision'])head.append(el('th',title));table.append(head);
  for(const c of value.candidates??[]){
    const row=el('tr',''), f=c.factors??{};
    for(const text of [c.key,c.score,c.related?'Direct':'General',f.reliability,f.exploration,f.history,f.music,`${f.preference} / −${f.recentPenalty}`,c.selection])row.append(el('td',String(text)));
    table.append(row);
  }
  const wrap=el('div','');wrap.className='inspect-table-wrap';wrap.append(table);root.append(wrap);
  root.append(el('p','Scores are heuristic policy priorities, not probabilities. Missing data is excluded; a Try response does not demonstrate benefit.'));
  for(const reason of value.missing??[])root.append(el('p',`Excluded / unavailable: ${reason}`));
  const details=el('details','');details.append(el('summary','Exact evidence and scoring JSON'),el('pre',JSON.stringify(value,null,2)));root.append(details);
}

import { createPairedVideo } from './paired-video.js';
import { explainMatch } from './comparison-explanation.js';
import { songTimelineTime, evidenceSeconds, songRange, songPair } from './evidence-time.js';
/** Explicit debug action: keep evidence fixed while live timing/analysis continues. */
export function createFrameEvidence(room, onReview = () => {}) {
  const host=document.createElement('section'); host.className='inspect-card'; host.hidden=true;
  document.getElementById('inspect-distant-groups').after(host);
  let generation=0, player=null;
  const node=(tag,text)=>{const n=document.createElement(tag); if(text)n.textContent=text; return n;};
  const close=node('button','Close video evidence');
  close.onclick=()=>{generation++;player?.dispose();player=null;host.hidden=true;host.replaceChildren();};
  async function open(summary, gi, mi) {
    const token=++generation, group=summary.groups[gi], match=group.matches[mi];
    player?.dispose();player=null;
    host.hidden=false; host.replaceChildren(close);
    host.append(node('h3',`Frozen evidence · ${group.group} · ${(match.similarity*100).toFixed(1)}%${match.mirrored?' · mirrored comparison (reference image flipped)':''}`));
    host.append(node('h3',`Song timeline · ${songPair(group, match)}`));
    host.append(node('p','Original-song time (minutes:seconds) at the clips’ current choreography positions (1×). Recording speed is already accounted for.'));
    const timingDetails = node('details');
    timingDetails.append(node('summary','Recording-time song positions / reference version'));
    timingDetails.append(node('p',`Recorded to song A ${songRange(group, true)} ↔ B ${songRange(match, true)} · reference ${summary.revision}. Moving a clip changes its timeline position; it does not change the music used during recording.`));
    host.append(timingDetails);
    const tableWrap=node('div');tableWrap.className='inspect-table-wrap';
    const table=node('table');table.className='inspect-table';
    const head=node('thead'), heading=node('tr');
    for(const label of ['Count frame','A · song timeline','B · song timeline','Frame pose']) heading.append(node('th',label));
    head.append(heading);table.append(head);
    const body=node('tbody');
    for(const c of match.counts ?? []) {
      const row=node('tr');
      for(const label of [`${c.count}`,evidenceSeconds(songTimelineTime(group,c.currentMusic)),evidenceSeconds(songTimelineTime(match,c.previousMusic)),`${(100*c.framePose).toFixed(0)}%`]) row.append(node('td',label));
      body.append(row);
    }
    table.append(body);tableWrap.append(table);host.append(tableWrap);
    const compared=match.comparedParts;
    host.append(node('p',compared ? `${compared.length===2?'Both sides compared together':'Only one comparable limb; not a bilateral or whole-body claim'}: ${compared.map(p=>`${p.currentPart} ↔ ${p.part} ${(100*p.similarity).toFixed(1)}%`).join(' · ')}. Group score is the weaker limb score.` : 'Legacy comparison: limb-group coverage was not recorded. Reopen the project to recompute.'));
    host.append(node('p',explainMatch(match).summary));
    const status=node('p','Requesting the exact scored four-count clips and frames from the phone. Music can continue; transfer may take a moment.');host.append(status);
    host.scrollIntoView({block:'nearest',behavior:'smooth'});
    try {
      const response=await fetch(`/projection/evidence/${room}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:summary.revision,group:gi,match:mi,includeVideo:true}),signal:AbortSignal.timeout(10000)});
      const request=await response.json();if(!response.ok)throw new Error(request.detail??'Request failed');
      for(let i=0;i<155;i++) {
        if(token!==generation)return;
        const r=await fetch(`/projection/evidence/${room}/${request.token}`,{signal:AbortSignal.timeout(10000)});const result=await r.json();
        if(token!==generation)return;
        if(!r.ok)throw new Error(result.detail??'Evidence expired');
        if(result.status==='error')throw new Error(result.error);
        if(result.status==='ready') {
          status.textContent='Both clips are limited to the scored four counts. Shared playback maps all 24 sampled phases, including different recording speeds. Frame evidence below shows the weaker compared limb, with representative samples near each count’s median pose score. Timing remains approximate within camera/encoding latency.';
          if(Object.values(result.timing ?? {}).includes('music_estimate')) status.textContent+=' Older recording: frame timing is estimated from phone playback. Record again for webcam-clock timestamps.';
          if(result.clips?.['0'] && result.clips?.['1'])player=createPairedVideo(host,[0,1].map(side=>({...result.clips[String(side)],title:`${side===0?'A · current':'B · reference'} · song ${songRange(side===0?group:match)}`,mirrored:side===1&&match.mirrored})));
          const review=node('div');review.className='inspect-actions';const verdict=node('p');
          for(const expected of ['same','different','uncertain']){
            const button=node('button',`My judgment: ${expected}`);
            button.onclick=()=>{
              try{
                let labels;try{labels=JSON.parse(localStorage.getItem('eight.similarityLabels.v1')??'[]');}catch{labels=[];}
                if(!Array.isArray(labels))labels=[];
                labels.push({at:new Date().toISOString(),expected,revision:summary.revision,group:group.group,current:summary.current,musicStart:group.musicStart,musicEnd:group.musicEnd,match,timing:result.timing});
                labels=labels.slice(-200);localStorage.setItem('eight.similarityLabels.v1',JSON.stringify(labels));
                onReview({version:1,labels});verdict.textContent=`Saved ${expected} locally. Included in Inspector JSON export; this does not change the decision threshold.`;
              }catch{verdict.textContent='Could not save the judgment in browser storage.';}
            };review.append(button);
          }
          host.append(review,verdict);
          const grid=node('div');grid.className='evidence-pair';
          for(let side=0;side<2;side++) {
            const column=node('div');column.append(node('h4',side===0?'Current recording':'Timeline reference'));
            column.append(node('p',`${result.sources[side].motifId} · ${side===0?match.currentPart:match.part} · ${result.timing?.[String(side)] ?? 'music_estimate'}`));
            for(const [i,frame] of result.frames[String(side)].entries()) {
              const figure=node('figure'), image=node('img'); image.src=frame.image;image.alt=`${side===0?'Current':'Reference'} count ${i+1} frame`;
              if(side===1 && match.mirrored) image.style.transform='scaleX(-1)';
              const c=match.counts[i], music=side===0?c.currentMusic:c.previousMusic;
              figure.append(image,node('figcaption',`Song timeline ${evidenceSeconds(songTimelineTime(side===0?group:match,music))} · count ${i+1} · phase ${c.phase.toFixed(2)}/4 · recorded-song ${evidenceSeconds(music)} · video-file ${evidenceSeconds(frame.videoTime)} · frame pose ${(c.framePose*100).toFixed(0)}% · count pose ${(c.pose*100).toFixed(0)}% / motion ${(c.motion*100).toFixed(0)}%`));column.append(figure);
            }
            grid.append(column);
          }
          host.append(grid);return;
        }
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
      throw new Error('Timed out. Check the phone connection and retry.');
    } catch(error) {if(token===generation)status.textContent=`Frames unavailable: ${error.message}`;}
  }
  return {open, pause: () => player?.pause()};
}

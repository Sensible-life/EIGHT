/** Explicit debug action: keep evidence fixed while live timing/analysis continues. */
export function createFrameEvidence(room) {
  const host=document.createElement('section'); host.className='inspect-card'; host.hidden=true;
  document.getElementById('inspect-distant-groups').after(host);
  let generation=0;
  const node=(tag,text)=>{const n=document.createElement(tag); if(text)n.textContent=text; return n;};
  const close=node('button','Close frame evidence');
  close.onclick=()=>{generation++;host.hidden=true;host.replaceChildren();};
  async function open(summary, gi, mi) {
    const token=++generation, group=summary.groups[gi], match=group.matches[mi];
    host.hidden=false; host.replaceChildren(close);
    host.append(node('h3',`Frozen evidence · ${group.group} · ${(match.similarity*100).toFixed(1)}%${match.mirrored?' · mirrored comparison (reference image flipped)':''}`));
    host.append(node('p',`Reference ${summary.revision} · current ${group.timelineStart.toFixed(2)}–${group.timelineEnd.toFixed(2)}s vs timeline ${match.timelineStart.toFixed(2)}–${match.timelineEnd.toFixed(2)}s`));
    const status=node('p','Requesting original-ratio frames from the phone. Music can continue; video transfer may take a moment.');host.append(status);
    host.scrollIntoView({block:'nearest',behavior:'smooth'});
    try {
      const response=await fetch(`/projection/evidence/${room}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:summary.revision,group:gi,match:mi})});
      const request=await response.json();if(!response.ok)throw new Error(request.detail??'Request failed');
      for(let i=0;i<155;i++) {
        if(token!==generation)return;
        const r=await fetch(`/projection/evidence/${room}/${request.token}`);const result=await r.json();
        if(!r.ok)throw new Error(result.detail??'Evidence expired');
        if(result.status==='error')throw new Error(result.error);
        if(result.status==='ready') {
          status.textContent='Same phase in each four-count window. Each pair shows a representative pose sample near that count’s median pose score; scores also include movement direction and speed across the count.';
          if(Object.values(result.timing ?? {}).includes('music_estimate')) status.textContent+=' Older recording: frame timing is estimated from phone playback. Record again for webcam-clock timestamps.';
          const grid=node('div');grid.className='evidence-pair';
          for(let side=0;side<2;side++) {
            const column=node('div');column.append(node('h4',side===0?'Current recording':'Timeline reference'));
            column.append(node('p',`${result.sources[side].motifId} · ${side===0?match.currentPart:match.part} · ${result.timing?.[String(side)] ?? 'music_estimate'}`));
            for(const [i,frame] of result.frames[String(side)].entries()) {
              const figure=node('figure'), image=node('img'); image.src=frame.image;image.alt=`${side===0?'Current':'Reference'} count ${i+1} frame`;
              if(side===1 && match.mirrored) image.style.transform='scaleX(-1)';
              const c=match.counts[i], music=side===0?c.currentMusic:c.previousMusic;
              figure.append(image,node('figcaption',`Count ${i+1} · phase ${c.phase.toFixed(2)}/4 · music ${music.toFixed(3)}s · video ${frame.videoTime.toFixed(3)}s · frame pose ${(c.framePose*100).toFixed(0)}% · count pose ${(c.pose*100).toFixed(0)}% / motion ${(c.motion*100).toFixed(0)}%`));column.append(figure);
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
  return {open};
}

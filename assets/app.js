import { catalogView, filterPapers, normalize, publicationKinds, resolveTopicIds, resolveKeywordIds } from './catalog-model.js?v=c7248caea1d2b67d8767284d26784398f0be58611bd3243278265a4034461732';

async function start() {
  const $ = id => document.getElementById(id);
  const tableVersion=document.querySelector('meta[name="table-version"]').content;
  const readingVersion=document.querySelector('meta[name="reading-version"]').content;
  const response=await fetch(`table-index.json?v=${tableVersion}`);
  if (!response.ok) throw new Error(`文献数据加载失败 (${response.status})`);
  const catalog=catalogView(await response.json());
  $('load-status').hidden=true;
  const paperMap=new Map(catalog.papers.map(p=>[p.id,p]));
  const rows=$('paper-rows'), card=$('paper-card'), panel=$('filter-panel');
  let currentPaper=null, anchor=null, activeColumn=null, filterAnchor=null;
  const state={}, readingCache=new Map();
  let readingStyles;
  const text=(tag,value,className)=>{const el=document.createElement(tag);el.textContent=value;if(className)el.className=className;return el;};
  const resource=(label,href,className)=>{const a=text('a',label,className);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;};
  const readingHref=paper=>{const url=new URL(paper.reading,location.href);url.searchParams.set('v',readingVersion);return url.href;};
  const unique=values=>[...new Set(values)];
  const years=catalog.papers.map(p=>Number(p.year)), minYear=Math.min(...years), maxYear=Math.max(...years);
  let tooltipAnchor=null;
  const keywordOptions=group=>catalog.keywordVocabulary.filter(term=>term.group===group)
    .map(term=>({id:term.id,label:term.zh,labelEn:term.en,originals:term.originals}));
  const dimensions={
    hasReading:[{id:'true',label:'有中文正文'},{id:'false',label:'仅书目'}],
    topic:catalog.taxonomy.topics,
    keyword:keywordOptions('core'),related:keywordOptions('related'),
    venue:catalog.taxonomy.venueGroups,
    journal:unique(catalog.papers.map(p=>p.journal)).map(id=>({id,label:catalog.papers.find(p=>p.journal===id).journalShort})).sort((a,b)=>a.label.localeCompare(b.label,'en')),
    publication:Object.entries(publicationKinds).filter(([id])=>catalog.papers.some(p=>p.metadata.publication.kind===id)).map(([id,label])=>({id,label})),
  };
  const columnKeys=column=>column==='journal' ? ['venue','publication','journal'] : column==='year' ? ['yearFrom','yearTo'] : [column];
  const titles={topic:'研究方向',keyword:'核心关键词',related:'关联关键词',journal:'期刊',year:'年份',hasReading:'链接'};
  const filters=()=>({...state,...($('search').value.trim() ? {q:$('search').value.trim()} : {})});
  function updateHash(paperId=null) {
    const params=new URLSearchParams();
    for(const [key,value] of Object.entries(filters()))for(const item of Array.isArray(value)?value:[value])params.append(key,String(item));
    if(paperId)params.set('paper',paperId);
    history.replaceState(null,'',`${location.pathname}${location.search}${params.size?'#'+params:''}`);
  }
  function countOptions(key) {
    const active=filters();delete active[key];
    const available=filterPapers(catalog.papers,active,catalog.searchAliases), counts=new Map();
    for(const p of available) {
      const values={hasReading:[String(Boolean(p.reading))],topic:p.classification.topics,keyword:p.core.map(term=>term.id),related:p.related.map(term=>term.id),venue:[p.classification.venueGroup],journal:[p.journal],publication:[p.metadata.publication.kind]}[key];
      for(const value of values)counts.set(value,(counts.get(value)||0)+1);
    }
    return counts;
  }
  function refreshCounts() {
    if(panel.hidden || activeColumn==='year')return;
    for(const key of columnKeys(activeColumn)) {
      const counts=countOptions(key);
      for(const label of panel.querySelectorAll(`label[data-key="${key}"]`))label.querySelector('.option-count').textContent=counts.get(label.dataset.value)||0;
    }
  }
  function renderOptions() {
    const year=activeColumn==='year';
    $('filter-search').hidden=year;$('filter-options').hidden=year;$('year-filter').hidden=!year;
    if(year){syncYearControls();return;}
    const query=normalize($('filter-search').value.trim()), groups=[];
    for(const key of columnKeys(activeColumn)) {
      const fieldset=document.createElement('fieldset');
      if(activeColumn==='journal')fieldset.append(text('legend',{venue:'期刊组',publication:'出版形式',journal:'期刊或出版渠道'}[key]));
      for(const option of dimensions[key]) {
        if(query && !normalize([option.label,option.labelEn,option.id,...(option.originals||[])].join(' ')).includes(query))continue;
        const label=text('label','','filter-option');label.dataset.key=key;label.dataset.value=option.id;label.title=option.id;
        const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=option.id;checkbox.checked=state[key]?.includes(option.id)||false;
        checkbox.setAttribute('aria-label',option.label);
        if(option.labelEn)checkbox.setAttribute('aria-description',option.labelEn);
        checkbox.addEventListener('change',()=>{
          const next=new Set(state[key]||[]);if(checkbox.checked)next.add(option.id);else next.delete(option.id);
          if(next.size)state[key]=[...next];else delete state[key];
          filter();
        });
        const count=text('span','','option-count');count.setAttribute('aria-hidden','true');
        const names=text('span','','option-label');names.append(text('span',option.label));
        if(option.labelEn) {
          const english=text('small',option.labelEn,'option-english');english.lang='en';names.append(english);
          const originals=(option.originals||[]).filter(value=>value!==option.label && value!==option.labelEn);
          if(originals.length)names.append(text('small',`登记原词：${originals.join('；')}`,'option-original'));
        }
        label.append(checkbox,names,count);fieldset.append(label);
      }
      if(fieldset.querySelector('label'))groups.push(fieldset);
    }
    $('filter-options').replaceChildren(...(groups.length?groups:[text('p','没有匹配的选项','option-empty')]));
    $('filter-options').scrollTop=0;
    refreshCounts();
  }
  function positionFilter() {
    if(panel.hidden || !filterAnchor)return;
    const rect=filterAnchor.getBoundingClientRect();
    panel.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))}px`;
    panel.style.top=`${Math.min(rect.bottom+8,innerHeight-panel.offsetHeight-8)}px`;
  }
  function closeFilter(restore=false) {
    panel.hidden=true;filterAnchor?.setAttribute('aria-expanded','false');
    if(restore)filterAnchor?.focus();activeColumn=null;filterAnchor=null;
  }
  function openFilter(button) {
    if(filterAnchor===button && !panel.hidden){closeFilter(true);return;}
    closeCard(false);closeFilter();hideTooltip();
    filterAnchor=button;activeColumn=button.dataset.column;
    $('filter-title').textContent=titles[activeColumn];$('filter-search').value='';
    panel.hidden=false;button.setAttribute('aria-expanded','true');renderOptions();positionFilter();$(activeColumn==='year'?'year-lower':'filter-search').focus({preventScroll:true});
  }
  const yearRange=()=>[state.yearFrom??minYear,state.yearTo??maxYear];
  function syncYearControls() {
    const [from,to]=yearRange();
    for(const [id,value] of [['year-from',from],['year-to',to],['year-lower',from],['year-upper',to]]) {
      const input=$(id);input.min=minYear;input.max=maxYear;input.value=value;input.disabled=minYear===maxYear;
    }
    $('year-lower').setAttribute('aria-valuemax',to);$('year-upper').setAttribute('aria-valuemin',from);
    const span=maxYear-minYear||1;
    $('year-selection').style.left=`${100*(from-minYear)/span}%`;
    $('year-selection').style.right=`${100*(maxYear-to)/span}%`;
    $('year-lower').style.zIndex=from===maxYear?'3':'1';
  }
  function setYearRange(from,to) {
    if(from===minYear && to===maxYear){delete state.yearFrom;delete state.yearTo;}
    else {state.yearFrom=from;state.yearTo=to;}
    syncYearControls();filter();positionFilter();
  }
  function changeYear(endpoint,value) {
    if(value===''){syncYearControls();return;}
    const year=Math.max(minYear,Math.min(maxYear,Math.round(Number(value))));
    if(!Number.isFinite(year)){syncYearControls();return;}
    const [from,to]=yearRange();
    setYearRange(endpoint==='from'?Math.min(year,to):from,endpoint==='to'?Math.max(year,from):to);
  }
  for(const [id,endpoint] of [['year-from','from'],['year-to','to'],['year-lower','from'],['year-upper','to']]) {
    $(id).addEventListener(id.startsWith('year-l')||id==='year-upper'?'input':'change',event=>changeYear(endpoint,event.target.value));
  }
  // Let the native thumbs handle drags; a track click moves the nearer endpoint.
  $('year-slider').addEventListener('pointerdown',event=>{
    if(event.target.matches('input') || minYear===maxYear)return;
    event.preventDefault();const rect=$('year-slider').getBoundingClientRect();
    const value=minYear+Math.round((maxYear-minYear)*Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)));
    const [from,to]=yearRange(),lower=Math.abs(value-from)<=Math.abs(value-to);
    changeYear(lower?'from':'to',value);$(lower?'year-lower':'year-upper').focus();
  });
  for(const button of document.querySelectorAll('.column-filter'))button.addEventListener('click',()=>openFilter(button));
  $('close-filter').addEventListener('click',()=>closeFilter(true));
  $('filter-search').addEventListener('input',renderOptions);
  $('clear-column').addEventListener('click',()=>{for(const key of columnKeys(activeColumn))delete state[key];filter();renderOptions();});
  function keywordCell(terms,key) {
    const cell=text('td','',key==='keyword'?'keywords-cell':'related-cell');
    cell.dataset.label=titles[key];
    for(const term of terms) {
      const button=text('button',term.zh,'keyword');button.type='button';
      button.setAttribute('aria-label',`筛选关键词：${term.zh}`);
      button.dataset.tooltip=term.originals.length
        ? `${term.en}\n作者原词：${term.originals.join('；')}` : term.en;
      button.addEventListener('click',()=>{closeFilter();state[key]=[term.id];filter();});
      cell.append(button);
    }
    return cell;
  }
  function render() {
    const active=filters(),papers=filterPapers(catalog.papers,active,catalog.searchAliases),chips=[];
    $('total-count').textContent=`${papers.length}/${catalog.total} 篇论文`;
    $('result-count').textContent=`${papers.length} / ${catalog.total} 篇文献`;
    for(const [key,values] of Object.entries(state).filter(([key])=>dimensions[key]))for(const value of values) {
      const label=dimensions[key].find(item=>item.id===value).label;
      const button=text('button',`${label} ×`,'filter-chip');button.type='button';button.setAttribute('aria-label',`移除筛选：${label}`);
      button.addEventListener('click',()=>{state[key]=state[key].filter(v=>v!==value);if(!state[key].length)delete state[key];filter();if(!panel.hidden)renderOptions();});chips.push(button);
    }
    if(state.yearFrom!==undefined || state.yearTo!==undefined) {
      const [from,to]=yearRange(),button=text('button',`${from===to?from:`${from}–${to}`} ×`,'filter-chip');button.type='button';button.setAttribute('aria-label','移除年份筛选');
      button.addEventListener('click',()=>setYearRange(minYear,maxYear));chips.push(button);
    }
    $('active-filters').replaceChildren(...chips);
    $('filter-summary').hidden=!chips.length;
    $('empty').hidden=papers.length>0;$('clear-search').hidden=!$('search').value;
    for(const button of document.querySelectorAll('.column-filter'))button.classList.toggle('is-active',columnKeys(button.dataset.column).some(key=>state[key]!==undefined));
    const fragment=document.createDocumentFragment();
    for(const paper of papers) {
      const tr=document.createElement('tr');tr.dataset.paper=paper.id;
      const topics=text('td','','direction-cell');
      for(const topic of paper.topicTerms) {
        const button=text('button',topic.label,'topic-tag');button.type='button';button.dataset.tooltip=topic.labelEn;button.dataset.tooltipClick='';
        button.setAttribute('aria-label',`${topic.label}，查看英文名称`);topics.append(button);
      }
      const journal=text('td','','journal-cell'),abbreviation=text('button',paper.journalShort,'journal-name');abbreviation.type='button';abbreviation.dataset.tooltip=paper.journal;abbreviation.dataset.tooltipClick='';abbreviation.setAttribute('aria-label',paper.journal);journal.append(abbreviation);
      const titleCell=text('td','','title-cell'),button=text('button',paper.title,'paper-title');button.type='button';button.dataset.paper=paper.id;
      button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');
      if(paper.titleZh)button.prepend(text('span',paper.titleZh,'title-zh'));
      titleCell.append(button,text('p',paper.authors,'authors'));
      const links=text('td','','links-cell');links.append(resource('原文',paper.original));
      if(paper.arxiv)links.append(resource('arXiv',paper.arxiv));if(paper.reading)links.append(resource(paper.readingLabel,readingHref(paper),'reading-link'));
      tr.append(titleCell,keywordCell(paper.core,'keyword'),keywordCell(paper.related,'related'),topics,journal,text('td',paper.year,'year-cell'),links);
      fragment.append(tr);
    }
    rows.replaceChildren(fragment);refreshCounts();
  }
  function filter(){hideTooltip();closeCard(false,false);render();$('papers').scrollTop=0;updateHash();}
  function resetFilters(){for(const key of Object.keys(state))delete state[key];$('search').value='';}
  $('search').addEventListener('input',filter);
  $('clear-search').addEventListener('click',()=>{$('search').value='';filter();$('search').focus();});
  for(const id of ['reset-filter','clear-filters'])$(id).addEventListener('click',()=>{closeFilter();resetFilters();filter();});
  document.addEventListener('pointerdown',event=>{if(!panel.hidden && !panel.contains(event.target) && !event.target.closest('.column-filter'))closeFilter();});
  $('papers').addEventListener('scroll',()=>{hideTooltip();positionFilter();},{passive:true});
  window.addEventListener('resize',positionFilter);
  document.addEventListener('keydown',event=>{if(event.key==='Escape' && !panel.hidden){event.preventDefault();closeFilter(true);}});

  function hideTooltip() {
    $('label-tooltip').hidden=true;tooltipAnchor?.removeAttribute('aria-describedby');tooltipAnchor=null;
  }
  function showTooltip(button) {
    hideTooltip();tooltipAnchor=button;button.setAttribute('aria-describedby','label-tooltip');
    const tooltip=$('label-tooltip');tooltip.textContent=button.dataset.tooltip;tooltip.hidden=false;
    const rect=button.getBoundingClientRect();
    tooltip.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-tooltip.offsetWidth-8))}px`;
    tooltip.style.top=`${rect.bottom+tooltip.offsetHeight+8<innerHeight?rect.bottom+6:Math.max(8,rect.top-tooltip.offsetHeight-6)}px`;
  }
  document.addEventListener('pointerover',event=>{const button=event.target.closest('[data-tooltip]');if(button && event.pointerType!=='touch')showTooltip(button);});
  document.addEventListener('pointerout',event=>{if(event.target.closest('[data-tooltip]') && !tooltipAnchor?.contains(event.relatedTarget))hideTooltip();});
  document.addEventListener('focusin',event=>{const button=event.target.closest('[data-tooltip]');if(button)showTooltip(button);});
  document.addEventListener('focusout',event=>{if(event.target.closest('[data-tooltip]'))hideTooltip();});
  document.addEventListener('click',event=>{const button=event.target.closest('[data-tooltip-click]');if(button?.isConnected)showTooltip(button);});
  document.addEventListener('pointerdown',event=>{if(!event.target.closest('[data-tooltip]'))hideTooltip();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideTooltip();});
  window.addEventListener('resize',hideTooltip);

  function loadReadingStyles() {
    if(!readingStyles)readingStyles=new Promise((resolve,reject)=>{
      const link=document.createElement('link');link.rel='stylesheet';link.href='assets/katex.min.css';
      link.onload=resolve;link.onerror=()=>{link.remove();readingStyles=null;reject(new Error('公式样式加载失败'));};
      document.head.append(link);
    });
    return readingStyles;
  }
  async function loadCardReading(paper) {
    if(!paper.reading)return;
    $('card-status').hidden=false;$('card-status').textContent='正在加载正文…';$('retry-card').hidden=true;
    if(!readingCache.has(paper.id)) {
      const url=readingHref(paper);
      readingCache.set(paper.id,Promise.all([fetch(url).then(async response=>{
        if(!response.ok)throw new Error(`正文加载失败 (${response.status})`);
        const doc=new DOMParser().parseFromString(await response.text(),'text/html'),body=doc.querySelector('main#reading');
        if(!body)throw new Error('阅读页面缺少正文');
        // Keep relative resource links equivalent to opening the standalone page.
        for(const element of body.querySelectorAll('a[href],img[src]')) {
          const attribute=element.matches('a')?'href':'src';
          element.setAttribute(attribute,new URL(element.getAttribute(attribute),url).href);
        }
        return body;
      }),loadReadingStyles()]).then(([body])=>body));
    }
    try {
      const body=await readingCache.get(paper.id);
      if(currentPaper?.id!==paper.id || card.hidden)return;
      $('card-reading').replaceChildren(...[...body.childNodes].map(node=>document.importNode(node,true)));
      $('card-reading').hidden=false;$('card-metadata').hidden=true;$('card-status').hidden=true;
    } catch(error) {
      readingCache.delete(paper.id);
      if(currentPaper?.id!==paper.id || card.hidden)return;
      $('card-status').textContent='正文加载失败，可重试或直接打开独立阅读页。';$('retry-card').hidden=false;
    }
  }
  $('retry-card').addEventListener('click',()=>{if(currentPaper)loadCardReading(currentPaper);});
  function openCard(id, button) {
    const paper = paperMap.get(id); if (!paper) return;
    if (anchor) anchor.setAttribute('aria-expanded','false');
    closeFilter();
    currentPaper = paper; anchor = button;
    if (anchor) anchor.setAttribute('aria-expanded','true');
    $('card-title').textContent = paper.title; $('card-direction').textContent = paper.topicLabels.join(' · ');
    $('card-authors').textContent = paper.authors;
    const publication=paper.metadata.publication;
    const issue=publication.volume ? ` ${publication.volume}${publication.issue ? `(${publication.issue})` : ''}` : '';
    const pages=publication.pages || publication.articleNumber;
    $('card-publication').textContent = `${paper.journal}${issue}${pages ? `, ${pages}` : ''} (${paper.year})`;
    $('card-status').hidden=true; $('retry-card').hidden=true;
    $('card-title-zh').textContent=paper.titleZh;
    $('author-terms').hidden=!paper.keywords.length;
    $('author-terms').open=false;
    $('author-terms').querySelector('p').textContent=paper.keywords.join(' · ');
    $('card-metadata').hidden=false;$('card-reading').hidden=true;$('card-reading').replaceChildren();
    $('card-links').replaceChildren(resource('原文',paper.original));
    if (paper.arxiv) $('card-links').append(resource('arXiv',paper.arxiv));
    if (paper.reading) $('card-links').append(resource(paper.readingLabel,readingHref(paper)));
    $('copy-link').textContent='复制链接'; $('copy-status').textContent='';
    card.setAttribute('aria-modal','true');
    card.hidden=false; $('backdrop').hidden=false; document.body.classList.add('dialog-open');
    card.querySelector('.card-scroll').scrollTop=0;
    updateHash(paper.id); $('close-card').focus({preventScroll:true});
    loadCardReading(paper);
  }
  function closeCard(restoreFocus = true, syncHash = true) {
    const wasOpen=!card.hidden, previous=anchor;
    card.hidden=true; $('backdrop').hidden=true; document.body.classList.remove('dialog-open');
    if (previous) previous.setAttribute('aria-expanded','false');
    anchor=null; currentPaper=null;
    if (wasOpen && syncHash) updateHash();
    if (wasOpen && restoreFocus && previous?.isConnected) {
      previous.focus({preventScroll:true});
    }
  }
  rows.addEventListener('click',event => {
    const button=event.target.closest('.paper-title'); if (!button) return;
    openCard(button.dataset.paper,button);
  });
  $('close-card').addEventListener('click',() => closeCard());
  $('backdrop').addEventListener('click',() => closeCard());
  document.addEventListener('keydown',event => {
    if (card.hidden) return;
    if (event.key==='Escape') { event.preventDefault(); closeCard(); }
    if (event.key==='Tab') {
      const focusables=[...card.querySelectorAll('button,a[href]')]; const first=focusables[0], last=focusables.at(-1);
      if (event.shiftKey && document.activeElement===first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement===last) { event.preventDefault(); first.focus(); }
    }
  });
  $('copy-link').addEventListener('click',async () => {
    if (!currentPaper) return;
    const url=new URL(location.href); url.hash=new URLSearchParams({paper:currentPaper.id}).toString();
    try { await navigator.clipboard.writeText(url.href); $('copy-link').textContent='已复制'; $('copy-status').textContent='论文链接已复制'; }
    catch { $('copy-link').textContent='复制失败'; $('copy-status').textContent='浏览器未允许复制，请打开详情后复制地址栏链接。'; }
  });
  function readHash() {
    const params=new URLSearchParams(location.hash.slice(1));
    resetFilters();
    $('search').value=params.get('q') || '';
    const keywords=resolveKeywordIds(catalog.keywordGlossary,[...params.getAll('keyword'),...params.getAll('related')]);
    for(const [key,options] of Object.entries(dimensions)) {
      const selected=key==='topic' ? resolveTopicIds(catalog.taxonomy.topics,params.getAll(key))
        : key==='keyword'||key==='related' ? keywords.filter(id=>options.some(o=>o.id===id))
        : params.getAll(key).filter(value=>options.some(item=>item.id===value));
      if(selected.length)state[key]=unique(selected);
    }
    const parsedYear=key=>{const value=params.get(key);return value!==null && /^\d{1,4}$/.test(value)?Math.max(minYear,Math.min(maxYear,Number(value))):null;};
    const from=parsedYear('yearFrom')??minYear,to=parsedYear('yearTo')??maxYear;
    if(from!==minYear || to!==maxYear){state.yearFrom=Math.min(from,to);state.yearTo=Math.max(from,to);}
    const section=params.get('section');
    if(section && !params.has('topic')) {
      const topics=resolveTopicIds(catalog.taxonomy.topics,[section]);
      if(topics.length)state.topic=topics;
    }
    const paper=paperMap.get(params.get('paper'));
    const archived=params.get('paper');
    $('archive-link').hash=!paper && /^p-[a-z0-9-]+$/.test(archived) ? 'paper='+archived : '';
    if(paper && !filterPapers([paper],filters(),catalog.searchAliases).length)resetFilters();
    closeCard(false,false);render();
    if(paper)openCard(paper.id,rows.querySelector(`button[data-paper="${paper.id}"]`));
  }
  window.addEventListener('hashchange',readHash);
  readHash();
}
start().catch(error=>{
  const status=document.getElementById('load-status');
  status.hidden=false; status.textContent='文献暂时未能加载，请刷新页面重试。';
  status.setAttribute('role','alert');
  console.error(error);
});

import type { BackupJob } from "./backups.ts";
import { escapeTranscript as e } from "./transcript-messages.ts";

export { transcriptDay, transcriptMessage } from "./transcript-messages.ts";
export { transcriptCss } from "./transcript-style.ts";

function transcriptDocument(title: string, body: string) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self'; base-uri 'none'; object-src 'none'"><title>${e(title)}</title><link rel="stylesheet" href="viewer/style.css"></head><body>${body}</body></html>`;
}

export type TranscriptPageInfo = { path: string; channel: string; count: number };
export function transcriptIndex(job: BackupJob, complete: boolean): string {
  const single = job.channels.length === 1;
  const channelName = single ? job.channels[0].name : "";
  const title = single ? (job.guild.id === job.actor ? "" : "# ") + channelName : "Tüm kanallar";
  const notice = job.volume
    ? `Cilt ${job.volume.index} / ${job.volume.total} · Bu ZIP yalnızca bu cildin mesajlarını içerir.`
    : complete ? "" : "Eksik yedek · Ayrıntılar yedek raporunda.";
  const rail = single ? "" : `<aside class="channelRail">
    <h2>${e(job.guild.name)}</h2>
    <nav aria-label="Yedek kanalları">
      <button data-channel="" aria-current="true"><span>Tüm kanallar</span></button>
      ${job.channels.map(channel => `<button data-channel="${e(channel.id)}" title="${e(channel.name)}"><span># ${e(channel.name)}</span><span>${channel.messages.toLocaleString("tr-TR")}</span></button>`).join("")}
    </nav>
  </aside>`;
  return transcriptDocument(single ? title : job.guild.name, `<div class="layout${single ? " singleChannel" : ""}">${rail}<main>
    <section id="reader">
      <header class="toolbar"><div class="toolbarInner">
        <div class="transcriptHeading">
          <div><h1 id="channelTitle">${e(title)}</h1><p>${single && job.guild.name !== channelName ? e(job.guild.name) + " · " : ""}${e(new Date(job.created).toLocaleDateString("tr-TR"))} · DiscordAsistan</p></div>
          <div class="archiveActions"><a href="manifest.json">Yedek raporu</a><button id="analysisButton" type="button">Sohbet analizi</button></div>
        </div>
        <form id="searchForm">
          <div class="searchRow"><input id="query" type="search" aria-label="Mesajlarda ara" placeholder="Metin, kullanıcı veya mesaj kimliği ara…"><button type="submit">Ara</button></div>
          <details class="filterDetails"><summary>Gönderen ve tarih filtreleri</summary><div class="filters">
            <label>Gönderen<input id="author" placeholder="Ad veya kimlik"></label>
            <label>Başlangıç<input id="from" type="date"></label>
            <label>Bitiş<input id="to" type="date"></label>
          </div></details>
        </form>
        ${notice ? `<p class="volumeNotice"${complete ? "" : " data-partial"}>${e(notice)}</p>` : ""}
        <p id="status" class="readerStatus">Arşiv açılıyor…</p>
      </div></header>
      <div id="messages" class="messages"></div>
      <div id="moreMessages" class="moreMessages" aria-hidden="true"></div>
    </section>
    <section id="analysis" class="analysis" hidden><div class="analysisInner">
      <h1>Sohbet analizi</h1><p>Seçili kanal ve arama filtrelerine uyan mesajların istatistikleri. Saatler UTC olarak gösterilir.</p>
      <button id="backToMessages">Mesajlara dön</button><div id="report"></div>
    </div></section>
  </main></div>
  <noscript><p>Konuşmayı okumak için bu yerel HTML dosyasında JavaScript etkin olmalı.</p></noscript>
  <script src="viewer/catalog.js"></script><script src="viewer/app.js"></script>`);
}

/** Serializable data is JavaScript, loaded by local script tags so file:// works without fetch. */
export function transcriptData(value: unknown) { return JSON.stringify(value).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029"); }

export const transcriptRuntime = String.raw`(() => {
  const catalog = window.transcriptCatalog, $ = id => document.getElementById(id);
  const channels = new Map(catalog.channels.map(channel => [channel.id, channel.name]));
  let channel = catalog.channels.length === 1 ? catalog.channels[0].id : '';
  let state, timer, analysisRevision = 0;
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = value => value.toLocaleString('tr');
  const fold = text => String(text || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ı','i');
  const sentinel = $('moreMessages');
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) void loadMore(state);
  }, {rootMargin: '0px 0px 480px'});
  let tail = Promise.resolve();
  function load(path) {
    const task = tail.then(()=>new Promise((resolve,reject)=>{
      const script = document.createElement('script');
      let result;
      window.transcriptPage = rows => { result = rows; };
      script.onload = ()=>{script.remove();result ? resolve(result) : reject(Error('Mesaj verisi okunamadı.'));};
      script.onerror = ()=>{script.remove();reject(Error('Arşiv dosyası bulunamadı: '+path));};
      script.src = path; document.head.append(script);
    }));
    tail = task.catch(()=>{}); return task;
  }
  function bars(title, entries) {
    const max = Math.max(1,...entries.map(e=>e[1]));
    return '<h3>'+esc(title)+'</h3>'+entries.map(([name,count])=>'<div class="barRow"><span title="'+esc(name)+'">'+esc(name)+'</span><div class="barTrack"><div class="bar" style="width:'+(count ? Math.max(1,count/max*100) : 0)+'%"></div></div><b>'+count.toLocaleString('tr')+'</b></div>').join('');
  }
  function selectedPages() {
    return channel ? catalog.pages.filter(page => page.channel === channel) : catalog.pages;
  }
  function readFilters() {
    const query = fold($('query').value.trim()), author = fold($('author').value.trim());
    const from = $('from').value, to = $('to').value;
    return {
      active: Boolean(query || author || from || to),
      matches(row) {
        return (!query || fold((row.text || '')+' '+row.author+' '+row.authorId+' '+row.id).includes(query))
          && (!author || fold(row.author+' '+row.authorId).includes(author))
          && (!from || row.date.slice(0,10) >= from) && (!to || row.date.slice(0,10) <= to);
      },
    };
  }
  function renderMatches(current, rows) {
    const html = rows.map(row => {
      const newChannel = row.channel !== current.lastChannel;
      const context = !channel && newChannel ? '<h2 class="channelContext"># '+esc(channels.get(row.channel) || row.channel)+'</h2>' : '';
      const divider = row.day && (newChannel || current.lastDay !== row.day) ? '<div class="dateDivider">'+esc(row.day)+'</div>' : '';
      current.lastChannel = row.channel;
      current.lastDay = row.day;
      return context + divider + row.html;
    }).join('');
    $('messages').insertAdjacentHTML('beforeend', html);
  }
  // Keep the archive in one scrollable document, reading local data as it comes into view.
  async function loadMore(current) {
    if (current !== state || current.loading || current.done || $('reader').hidden) return;
    observer.unobserve(sentinel);
    current.loading = true;
    try {
      do {
        if (current.next >= current.pages.length) break;
        const rows = await load(current.pages[current.next++].path);
        if (current !== state) return;
        const matches = rows.filter(current.filter.matches);
        current.count += matches.length;
        if (matches.length) renderMatches(current, matches);
        if (current.anchor) {
          const target = $(current.anchor);
          if (target) {
            target.scrollIntoView({block:'center'});
            current.anchor = '';
          }
        }
      } while (current.anchor);
      current.done = current.next >= current.pages.length;
      if (current.done && !current.count) $('messages').innerHTML = current.filter.active
        ? '<p class="empty">Bu filtrelerle eşleşen mesaj yok.</p>' : '<p class="empty">Bu konuşmada kayıtlı mesaj yok.</p>';
      const status = current.filter.active
        ? number(current.count)+' sonuç'+(current.done ? '' : ' · Arama kaydırdıkça devam eder')
        : number(current.total)+' mesaj';
      $('status').textContent = status;
    } catch (error) {
      if (current !== state) return;
      current.done = true;
      $('status').textContent = error.message+' ZIP dosyasının tamamını çıkartıp index.html dosyasını aç.';
    } finally {
      current.loading = false;
      if (current === state && !current.done) observer.observe(sentinel);
    }
  }
  function search(anchor = '') {
    observer.unobserve(sentinel);
    const pages = selectedPages();
    state = {pages, anchor, filter:readFilters(), next:0, count:0, total:pages.reduce((n, page) => n+page.count,0)};
    $('messages').replaceChildren();
    $('status').textContent = 'Mesajlar açılıyor…';
    window.scrollTo(0, 0);
    void loadMore(state);
  }
  async function showAnalysis() {
    const revision = ++analysisRevision, filter = readFilters(), pages = selectedPages();
    const authors = new Map(), days = new Map(), hours = Array(24).fill(0);
    let count = 0, characters = 0, words = 0, attachments = 0, links = 0, embeds = 0;
    $('report').innerHTML = '<p class="readerStatus" role="status">Analiz hazırlanıyor…</p>';
    try {
      for (const page of pages) {
        const rows = await load(page.path);
        if (revision !== analysisRevision) return;
        for (const row of rows) {
          if (!filter.matches(row)) continue;
          const text = row.text || '';
          count++; characters += text.length; words += text.trim() ? text.trim().split(/\s+/).length : 0;
          attachments += row.attachments; embeds += row.embeds; links += (text.match(/https?:\/\/\S+/g)||[]).length;
          authors.set(row.authorId,{id:row.authorId,name:row.author,count:(authors.get(row.authorId)?.count||0)+1});
          const date = new Date(row.date); if(Number.isFinite(date.getTime())) { const day=date.toISOString().slice(0,10); days.set(day,(days.get(day)||0)+1); hours[date.getUTCHours()]++; }
        }
      }
      if (revision !== analysisRevision) return;
      const metrics = [['Mesaj',count],['Katılımcı',authors.size],['Sözcük',words],['Karakter',characters],['Ek dosya',attachments],['Embed',embeds],['Bağlantı',links]];
      $('report').innerHTML = '<div class="totals">'+metrics.map(([name,value])=>'<div><strong>'+value.toLocaleString('tr')+'</strong><span>'+name+'</span></div>').join('')+'</div>'+bars('Günlük mesajlar', [...days].sort((a,b)=>a[0].localeCompare(b[0])).slice(-90))+bars('Günün saatleri (UTC)',hours.map((count,hour)=>[String(hour).padStart(2,'0')+':00',count]))+bars('En çok yazan katılımcılar',[...authors.values()].sort((a,b)=>b.count-a.count).slice(0,20).map(a=>[a.name+' · '+a.id,a.count]));
    } catch(error) {
      if (revision === analysisRevision) $('report').textContent = error.message;
    }
  }
  document.querySelectorAll('[data-channel]').forEach(button=>button.addEventListener('click',()=>{
    clearTimeout(timer);
    analysisRevision++;
    channel = button.dataset.channel;
    document.querySelectorAll('[data-channel]').forEach(b=>b.setAttribute('aria-current',String(b===button)));
    $('channelTitle').textContent = channel ? '# '+channels.get(channel) : 'Tüm kanallar';
    $('analysis').hidden=true; $('reader').hidden=false; search();
  }));
  $('searchForm').addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);search();});
  ['query','author','from','to'].forEach(id=>$(id).addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(search,250);}));
  $('messages').addEventListener('error',event=>{
    if (event.target instanceof HTMLImageElement && event.target.matches('.avatar img')) event.target.remove();
  },true);
  let readerScroll = 0;
  $('analysisButton').addEventListener('click',()=>{
    readerScroll = scrollY;
    $('reader').hidden=true;$('analysis').hidden=false;$('backToMessages').focus();
    void showAnalysis();
  });
  $('backToMessages').addEventListener('click',()=>{
    analysisRevision++;
    $('reader').hidden=false;$('analysis').hidden=true;
    $('analysisButton').focus({preventScroll:true});
    window.scrollTo(0, readerScroll);
    if (!state.done) observer.observe(sentinel);
  });
  search(/^#message-\d{1,20}$/.test(location.hash) ? location.hash.slice(1) : '');
})();`;

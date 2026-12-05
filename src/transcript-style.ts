export const transcriptCss = `
:root {
  color-scheme: light;
  font: 15px/1.5 Inter, "Segoe UI", system-ui, sans-serif;
  background: #fff;
  color: #202938;
  --side: #f4f6f9;
  --surface: #fff;
  --raised: #eef2f6;
  --rule: #dce2ea;
  --muted: #606c7e;
  --link: #95421f;
  --accent: #ffb087;
  --accent-soft: #fff0e7;
  --gutter: 30px;
}
* { box-sizing: border-box; }
body { margin: 0; }
button, input { font: inherit; }
button, summary { cursor: pointer; }
:where(button, a, input, summary):focus-visible { outline: 2px solid var(--link); outline-offset: 3px; }
::selection { background: #ffd8c2; color: #202938; }
a { color: var(--link); text-underline-offset: 3px; }
a:hover { text-decoration: underline; }
button, input {
  border: 1px solid var(--rule);
  border-radius: 7px;
  background: var(--surface);
  color: inherit;
  min-width: 0;
}
button { padding: 7px 12px; }
button:hover:not(:disabled) { background: var(--raised); }
button:disabled { opacity: .5; cursor: default; }
input { padding: 8px 10px; }
input::placeholder { color: var(--muted); }
.layout { display: grid; grid-template-columns: 224px minmax(0, 1fr); min-height: 100vh; }
.layout.singleChannel { display: block; }
.channelRail {
  position: sticky;
  top: 0;
  height: 100vh;
  overflow: auto;
  padding: 24px 13px;
  background: var(--side);
  border-inline-end: 1px solid var(--rule);
}
.channelRail h2 { margin: 0 8px 16px; font-size: 16px; overflow-wrap: anywhere; }
.channelRail nav { display: grid; gap: 3px; }
.channelRail button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  text-align: start;
  border-color: transparent;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
}
.channelRail button[aria-current="true"] { color: var(--link); background: var(--accent-soft); border-color: #e8b399; }
.channelRail button span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.channelRail button span + span { font-variant-numeric: tabular-nums; }
.layout main { min-width: 0; }
.toolbar {
  padding: 22px var(--gutter) 16px;
  border-bottom: 1px solid var(--rule);
}
.toolbarInner, .analysisInner { max-width: calc(960px - 2 * var(--gutter)); margin-inline: auto; }
.messages { max-width: 960px; margin-inline: auto; }
.transcriptHeading { display: flex; align-items: start; gap: 16px; justify-content: space-between; flex-wrap: wrap; }
.transcriptHeading p { margin: 3px 0 0; color: var(--muted); font-size: 12px; }
.transcriptHeading h1, .analysis h1 { margin: 0; font-size: 24px; letter-spacing: -.025em; line-height: 1.25; overflow-wrap: anywhere; }
.archiveActions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; font-size: 13px; }
.archiveActions a { color: var(--muted); }
.archiveActions button { background: var(--side); }
.searchRow { display: flex; gap: 8px; margin-top: 14px; }
.searchRow input { flex: 1; }
.searchRow button { background: var(--accent); border-color: transparent; font-weight: 600; }
.searchRow button:hover { background: #ffa475; }
.filterDetails { margin-top: 9px; color: var(--muted); font-size: 12px; }
.filterDetails summary { width: fit-content; }
.filters { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; }
.filters label { flex: 1 1 130px; display: grid; gap: 4px; min-width: 0; }
.readerStatus, .volumeNotice { color: var(--muted); font-size: 12px; margin: 9px 0 0; }
.volumeNotice[data-partial] { color: var(--link); }
.messages { padding: 12px var(--gutter) 24px; min-height: 160px; }
.moreMessages { height: 1px; }
.channelContext {
  margin: 19px 0 5px;
  color: var(--link);
  font-size: 14px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.dateDivider {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  margin: 16px 0 8px;
}
.dateDivider::before, .dateDivider::after { content: ""; min-width: 12px; flex: 1; border-top: 1px solid var(--rule); }
.transcriptMessage {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding: 10px 10px 10px 8px;
  margin-inline: -8px;
  border-radius: 8px;
  scroll-margin-top: 12px;
  content-visibility: auto;
  contain-intrinsic-block-size: auto 46px;
}
.transcriptMessage:hover, .transcriptMessage:focus-within { background: var(--side); }
.transcriptMessage:target { background: var(--accent-soft); }
.avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  overflow: hidden;
  background: #e5ebf5;
  color: #394d6c;
  font-size: 12px;
  font-weight: 700;
}
.avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: inherit; }
.avatar[data-tone="1"] { background: #e1efe7; color: #325d49; }
.avatar[data-tone="2"] { background: #f7e5eb; color: #753b54; }
.avatar[data-tone="3"] { background: #e1edf4; color: #37556b; }
.avatar[data-tone="4"] { background: #f9eadd; color: #6e4a32; }
.avatar[data-tone="5"] { background: #ede7f4; color: #594171; }
.messageBody { min-width: 0; overflow-wrap: anywhere; }
.messageBody header { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 8px; }
.messageBody header strong { font-weight: 650; }
.messageBody time, .subtext { color: var(--muted); font-size: 12px; }
.bot { font-size: 10px; font-weight: 600; background: var(--raised); padding: 0 5px; border-radius: 3px; color: var(--muted); }
.messageId { margin-inline-start: auto; color: var(--muted); font-size: 12px; text-decoration: none; }
.reply {
  margin: 0 0 4px;
  border-inline-start: 1px solid #aab6c6;
  padding-inline-start: 9px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.reply a { color: inherit; text-decoration: none; }
.reply a:hover { color: var(--link); }
.richText { overflow-wrap: anywhere; }
.markdownLine, blockquote { white-space: pre-wrap; }
.markdownBlank { height: .75em; }
.richText :is(h3, h4, h5) { margin: .45em 0 .15em; font-size: 1.15em; }
.richText :is(ul, ol) { margin: .35em 0; padding-inline-start: 1.5em; }
.messageContent { max-width: 80ch; }
.messageContent:empty, .embedFields:empty, .messageComponents:empty { display: none; }
.mention { border-radius: 3px; padding: 0 3px; background: var(--accent-soft); color: var(--link); }
.embed, .componentCard {
  --card-accent: #e8b399;
  max-width: 530px;
  padding: 12px 14px;
  margin: 8px 0;
  border: 1px solid var(--rule);
  border-inline-start-color: var(--card-accent);
  border-radius: 8px;
  background: var(--side);
}
.embed { display: flow-root; }
.embed h3 { font-size: 15px; margin: 3px 0; }
.embed small, .componentSelect small { color: var(--muted); }
.embedFooter { display: block; margin-top: 8px; }
.embedFields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px 12px;
  margin-top: 9px;
  font-size: 13px;
}
.embedField { grid-column: 1 / -1; min-width: 0; }
.embedField.isInline { grid-column: auto; }
.embedThumb { float: inline-end; width: 72px; margin-inline-start: 12px; }
.embed img, .embed video, .attachment img, .attachment video, .messageComponents img, .messageComponents video {
  display: block;
  max-width: 100%;
  max-height: 360px;
  object-fit: contain;
  border-radius: 6px;
}
.embed > img { margin-top: 8px; }
.mediaLink { display: inline-block; margin-top: 5px; font-size: 13px; }
.embedFields:not(:empty) { clear: both; }
.attachment {
  display: grid;
  justify-items: start;
  gap: 5px;
  max-width: 530px;
  margin: 8px 0;
}
.fileInfo {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  padding: 6px 9px;
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 6px;
  font-size: 13px;
}
.fileInfo small, .componentMediaLabel { color: var(--muted); font-size: 12px; }
.transcriptMessage audio { max-width: 100%; }
.unavailable { color: #a63442; font-size: 13px; }
.messageComponents { max-width: 530px; margin-top: 6px; }
.componentActions, .reactions { display: flex; align-items: start; gap: 6px; flex-wrap: wrap; }
.componentActions { margin-top: 5px; }
.componentButton, .componentSelect {
  display: inline-block;
  padding: 5px 9px;
  border: 1px solid var(--rule);
  border-radius: 6px;
  background: var(--raised);
  font-size: 13px;
}
.componentButton[data-style="1"] { background: var(--accent-soft); color: var(--link); }
.componentButton[data-style="3"] { background: #e1efe7; color: #325d49; }
.componentButton[data-style="4"] { background: #f7e5eb; color: #753b54; }
.componentSelect ul { margin: 5px 0 0; padding-inline-start: 20px; }
.componentSelect small { display: block; }
.componentSection { display: flex; align-items: start; justify-content: space-between; gap: 8px; }
.componentThumb { flex: 0 1 84px; }
.componentGallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); gap: 6px; }
.componentGallery figure { margin: 0; min-width: 0; }
.componentSeparator { margin: 7px 0; min-height: 1px; }
.componentSeparator.isLarge { margin: 14px 0; }
.componentSeparator.withLine { border-top: 1px solid var(--rule); }
.componentFile { margin-top: 6px; }
.reactions { margin-top: 7px; }
.reactions span { display: flex; gap: 6px; background: var(--surface); border: 1px solid var(--rule); border-radius: 6px; padding: 2px 7px; font-size: 12px; }
.reactions b { color: var(--muted); }
pre { background: var(--side); border: 1px solid var(--rule); border-radius: 6px; margin: 5px 0; padding: 10px; overflow: auto; }
code { background: var(--side); padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: .92em; }
pre code { padding: 0; }
blockquote { margin: 5px 0; padding-inline-start: 10px; border-inline-start: 1px solid var(--muted); color: var(--muted); }
.spoiler { display: inline-block; max-width: 100%; background: var(--raised); border-radius: 4px; padding: 0 5px; }
.empty { padding: 22px 0; color: var(--muted); font-size: 13px; }
.analysis { padding: 24px var(--gutter); }
.analysis h3 { margin: 24px 0 10px; }
.analysis p { color: var(--muted); }
.totals { display: flex; gap: 14px 24px; flex-wrap: wrap; padding: 14px 0; border-bottom: 1px solid var(--rule); }
.totals strong { display: block; font-size: 22px; }
.totals span { color: var(--muted); font-size: 12px; }
.barRow { display: grid; grid-template-columns: minmax(72px, 160px) minmax(0, 1fr) 54px; gap: 10px; align-items: center; font-size: 12px; margin: 7px 0; }
.barTrack, .bar { height: 12px; border-radius: 3px; }
.barTrack { background: var(--raised); }
.bar { background: var(--accent); }
.barRow b { text-align: right; font-variant-numeric: tabular-nums; }
.barRow span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
noscript p { padding: 12px var(--gutter); }
@media (max-width: 760px) {
  :root { --gutter: 16px; }
  .layout { display: block; }
  .channelRail { position: static; height: auto; padding: 10px var(--gutter); border-inline-end: 0; border-bottom: 1px solid var(--rule); }
  .channelRail h2 { margin: 0 0 5px; }
  .channelRail nav { display: flex; overflow: auto; }
  .channelRail button { flex: 0 0 auto; max-width: 225px; }
  .transcriptMessage { grid-template-columns: 32px minmax(0, 1fr); gap: 9px; scroll-margin-top: 10px; }
  .avatar { width: 32px; height: 32px; }
  .embedFields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`;

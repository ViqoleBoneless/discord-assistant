// Reveal a navigation group through its public button before selecting a tool.
export async function revealTool(page, label) {
  label = ({'Toplu Sunucu İşlemleri':'Sunucu çıkıcı','DM ve Arkadaşlar':'Dm Temizleyici'})[label] || label;
  const routes = ['Genel bakış','Arşivler','Yedek kasası','Kanal yedekleri','Sunucular','Sunucu Yönetimi','Konuşmalar','Arkadaşlar','Dm Temizleyici','Güvenlik','Emojiler','Sunucu medyası','Embed çıkarıcı','Sunucu şablonları','Kopyalayıcı','Profil & ID','Toplu DM','Webhook Studio','Sunucu çıkıcı','Rich Presence','Vencord Studio','AI Asistan','Terminal','İşlem merkezi','Ayarlar'];
  if (!routes.includes(label)) return;
  await page.waitForFunction(name => [...document.querySelectorAll('.sidebar [data-tool]')].some(b => b.dataset.tool === name), {}, label);
  await page.evaluate(name => {
    const button = [...document.querySelectorAll('.sidebar [data-tool]')].find(b => b.dataset.tool === name);
    const group = button?.closest('.navGroup');
    const toggle = group?.querySelector('.navGroupToggle');
    if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
  }, label);
}

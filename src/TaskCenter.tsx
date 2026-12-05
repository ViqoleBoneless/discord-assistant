import { useSyncExternalStore } from "react";
import { taskControls, navigateTask } from "./task-control";
export function TaskCenter() {
  const tasks = useSyncExternalStore(
    taskControls.subscribe,
    taskControls.snapshot,
  );
  const interrupted=useSyncExternalStore(taskControls.subscribe,taskControls.interrupted);
  return (
    <section className="liveTasks" aria-label="Etkin işler">
      <h2>Etkin işler · {tasks.length}</h2>
      <p className="resourceHint">
        Durdur, modülün güvenli durma kuralını uygular. Devam eden yazmanın
        sonucu kaydedilir; sonraki adıma geçilmez. Tek istekli işlemlerde sonucu
        bekle. Devam için ilgili modülde kayıt ve kapsam yeniden incelenir.
      </p>
      {tasks.map((t) => (
        <article className="resourceRow" key={t.key}>
          <div>
            <strong>{t.title}</strong>
            <small>{t.detail}</small>
          </div>
          {t.stop && (
            <button
              className="textButton"
              disabled={t.stopping}
              onClick={() => taskControls.stop(t.key)}
            >
              {t.stopping ? "Durduruluyor…" : "İşi durdur"}
            </button>
          )}
          <button
            className="textButton"
            onClick={() => {
              navigateTask(t.route);
              if (t.show) requestAnimationFrame(() => t.show?.());
            }}
          >
            İşlemi aç
          </button>
        </article>
      ))}
      {!tasks.length && (
        <p className="resourceHint">
          Bu pencerede çalışan bir iş yok. Kesilen işler kendiliğinden yeniden
          başlatılmaz.
        </p>
      )}
      {!!interrupted.length&&<><h3>Önceki oturumda kesilen işler</h3><p className="resourceHint">Sonuçları ilgili araçta kontrol et. Otomatik yeniden gönderim yapılmaz; yedeklerde kayıtlı ilerlemeden devam edebilirsin.</p>{interrupted.map(t=><article className="resourceRow" key={t.key}><div><strong>{t.title}</strong><small>{t.detail} · {new Date(t.at).toLocaleString("tr")}</small></div><button onClick={()=>navigateTask(t.route)}>Kaydı aç</button><button onClick={()=>taskControls.dismiss(t.key)}>Listeden kaldır</button></article>)}</>}
    </section>
  );
}

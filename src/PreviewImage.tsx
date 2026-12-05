import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { previewMediaUrl } from "./preview-media";
export function PreviewImage({
  url,
  label,
  kind = "image",
}: {
  url: string;
  label: string;
  kind?: "image" | "thumbnail" | "icon" | "avatar";
}) {
  const [loaded, setLoaded] = useState(""),
    [failed, setFailed] = useState("");
  let source = "";
  try {
    source = previewMediaUrl(url);
  } catch {}
  const show = loaded === source && !!source && failed !== source;
  return (
    <div className={"previewMedia " + kind}>
      {show ? (
        <img
          src={source}
          alt={label}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(source)}
        />
      ) : (
        <>
          <ImageIcon size={kind === "image" ? 22 : 16} />
          <span>
            {label}
            {failed === source && source ? " yüklenemedi" : ""}
          </span>
          <button
            type="button"
            className="textButton"
            disabled={!source}
            onClick={() => {
              setFailed("");
              setLoaded(source);
            }}
          >
            {failed === source && source ? "Yeniden yükle" : "Görseli yükle"}
          </button>
          {!source && <small>Önizleme için genel HTTPS adresi gerekli.</small>}
        </>
      )}
    </div>
  );
}

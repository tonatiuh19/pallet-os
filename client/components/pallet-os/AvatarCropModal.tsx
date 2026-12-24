import { useCallback, useEffect, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cropImageToBlob } from "@/lib/cropImage";
import ErrorNote from "@/components/pallet-os/ErrorNote";

type Props = {
  open: boolean;
  imageSrc: string | null;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSave: (blob: Blob) => void | Promise<void>;
};

export default function AvatarCropModal({ open, imageSrc, busy, error, onClose, onSave }: Props) {
  const { t } = useTranslation();
  const [zoom, setZoom] = useState(1);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [area, setArea] = useState<Area | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => setLoaded(false), [imageSrc]);
  const [encoding, setEncoding] = useState(false);

  const onCropComplete = useCallback((_area: Area, pixels: Area) => {
    setArea(pixels);
  }, []);

  const save = async () => {
    if (!imageSrc || !area || busy || encoding) return;
    setEncoding(true);
    try {
      const blob = await cropImageToBlob(imageSrc, area, { size: 512, mime: "image/jpeg", quality: 0.92 });
      await onSave(blob);
    } finally {
      setEncoding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("profile.cropTitle")}</DialogTitle>
        </DialogHeader>
        <div className="relative h-72 overflow-hidden rounded-2xl bg-tea-900">
          {imageSrc ? (
            <Cropper onMediaLoaded={() => setLoaded(true)} image={imageSrc} crop={crop} zoom={zoom} aspect={1} cropShape="round" showGrid={false} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} />
          ) : null}
          {loaded ? null : <span className="pallet-bone pallet-bone-tea !absolute inset-0" aria-hidden />}
        </div>
        <label className="block text-sm">
          <span>{t("profile.zoom")}</span>
          <input className="mt-2 w-full" type="range" min={1} max={3} step={0.05} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
        </label>
        <ErrorNote error={error ?? null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="pallet-press rounded-full px-4 py-2 text-sm hover:bg-tea-50" onClick={onClose} disabled={busy || encoding}>{t("profile.cancel")}</button>
          <button type="button" className="pallet-press rounded-full bg-tea-900 px-4 py-2 text-sm text-jasmine disabled:opacity-50" onClick={() => void save()} disabled={!area || busy || encoding}>
            {busy || encoding ? <Loader2 className="h-4 w-4 animate-spin" /> : t("profile.cropSave")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

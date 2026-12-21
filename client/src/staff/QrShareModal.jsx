// QR code dialog for a public registration form: view, download PNG, print, copy link.
// Shared by the admin QR page and the employer's read-only QR page.
import React from "react";
import { toast } from "react-hot-toast";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Download, Printer, ExternalLink } from "lucide-react";
import { Modal, Button } from "../employee/ui";

// The QR encodes the address of the site the staff member is using
export const registrationUrl = (formId) => `${window.location.origin}/intern-registration/${formId}`;

export const copyRegistrationLink = async (formId) => {
  try {
    await navigator.clipboard.writeText(registrationUrl(formId));
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy — select the link instead");
  }
};

const QrShareModal = ({ form, onClose }) => {
  if (!form) return null;
  const url = registrationUrl(form.formId);
  const canvasId = `qr-${form.formId}`;
  const png = () => document.getElementById(canvasId)?.toDataURL("image/png");

  const downloadPng = () => {
    const a = document.createElement("a");
    a.href = png();
    a.download = `${form.title.replace(/[^a-z0-9]+/gi, "_")}_QR.png`;
    a.click();
  };
  const print = () => {
    const w = window.open("", "_blank", "width=600,height=760");
    if (!w) { toast.error("Allow pop-ups to print"); return; }
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    w.document.write(`<!doctype html><html><head><title>${esc(form.title)}</title><style>
      body{font-family:Inter,system-ui,sans-serif;text-align:center;padding:40px;color:#0f172a}
      h1{font-size:24px;margin:0 0 6px} p{color:#475569;margin:0 0 24px} img{width:320px;height:320px}
      .u{font-size:12px;color:#64748b;margin-top:16px;word-break:break-all}</style></head><body>
      <h1>${esc(form.title)}</h1><p>SS Infotech · Scan to register for the internship</p>
      <img src="${png()}" alt="QR code"/><div class="u">${esc(url)}</div>
      <script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy — select the link instead");
    }
  };

  return (
    <Modal open onClose={onClose} title={form.title} footer={
      <>
        <Button variant="secondary" icon={Copy} onClick={copy}>Copy link</Button>
        <Button variant="secondary" icon={Printer} onClick={print}>Print</Button>
        <Button icon={Download} onClick={downloadPng}>Download PNG</Button>
      </>
    }>
      <div className="flex flex-col items-center text-center">
        {!form.enabled && <p className="mb-3 w-full rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This form is disabled — the QR opens a "closed" page until you enable it.</p>}
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <QRCodeCanvas id={canvasId} value={url} size={240} marginSize={2} level="M" />
        </div>
        <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex max-w-full items-center gap-1 break-all text-sm text-violet-700 hover:underline">
          <ExternalLink className="h-4 w-4 shrink-0" />{url}
        </a>
      </div>
    </Modal>
  );
};

export default QrShareModal;

// Shows login details generated for new interns, once, with copy + download.
import React from "react";
import { toast } from "react-hot-toast";
import { Copy, Download, KeyRound } from "lucide-react";
import { Modal, Button } from "../employee/ui";
import { downloadCredentials } from "./fileUtils";

const CredentialsDialog = ({ open, onClose, credentials = [], title = "Login details", fileBase = "intern", note }) => {
  const copyAll = async () => {
    const text = credentials.map((c) => `${c.name} — Login (email): ${c.loginId} — Password: ${c.password}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy — select the text instead");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="lg"
      footer={
        <>
          <Button variant="secondary" icon={Copy} onClick={copyAll}>Copy</Button>
          {credentials.length > 1 && (
            <Button variant="secondary" icon={Download} onClick={() => downloadCredentials(credentials, fileBase)}>Download CSV</Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="mb-3 flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
        {note || `Share these with the intern${credentials.length > 1 ? "s" : ""} now. They log in at the intern portal and can change the password in their profile.`}
      </div>
      <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Login (email)</th><th className="px-3 py-2">Password</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {credentials.map((c, i) => (
              <tr key={`${c.loginId}-${i}`}>
                <td className="px-3 py-2"><p className="font-medium text-slate-800">{c.name}</p><p className="text-xs text-slate-500">{c.email}</p></td>
                <td className="px-3 py-2 font-mono text-slate-800">{c.loginId}</td>
                <td className="px-3 py-2 font-mono text-slate-800">{c.password}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
};

export default CredentialsDialog;

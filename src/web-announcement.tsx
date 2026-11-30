import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { api } from "./api";
import { Button, Dialog, ErrorState, Spinner } from "./ui";
import "./web-announcement.css";

type AnnouncementPopup = { id: number; title: string; body: string };
type AnnouncementResponse = { announcement?: AnnouncementPopup | null };

export function WebAnnouncementPopup({ username }: { username: string }) {
  const [notice, setNotice] = useState<AnnouncementPopup | null>(null);
  const [deferred, setDeferred] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<AnnouncementResponse>("/api/user/announcements", {
      signal: controller.signal, skipCache: true,
    }).then(data => {
      if (!controller.signal.aborted) setNotice(data.announcement ?? null);
    }).catch(() => {});
    return () => controller.abort();
  }, [username, revision]);

  const noticeID = notice?.id;
  useEffect(() => {
    if (!noticeID || deferred || saving) return;
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (document.hidden || checking || controller.signal.aborted) return;
      checking = true;
      try {
        const data = await api.get<AnnouncementResponse>("/api/user/announcements?id=" + noticeID, {
          signal: controller.signal, skipCache: true,
        });
        if (controller.signal.aborted) return;
        const updated = data.announcement;
        if (updated?.id === noticeID) {
          setNotice(current => current?.title === updated.title && current.body === updated.body ? current : updated);
        } else {
          setNotice(null);
          setFailed(false);
          setRevision(value => value + 1);
        }
      } catch {
        // Keep the visible announcement during brief connection failures.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [noticeID, deferred, saving]);

  if (!notice || deferred) return null;

  const acknowledge = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await api.post("/api/user/announcements", { id: notice.id });
      setNotice(null);
      setRevision(value => value + 1);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return <Dialog title={notice.title || "站内公告"} headerIcon={<span className="web-announcement-icon"><Megaphone size={22}/></span>}
    onClose={() => setDeferred(true)} dismissible={!saving} medium>
    <div className="web-announcement-body">
      <div className="web-announcement-text">{notice.body}</div>
      {failed && <ErrorState message="未能记录已读，请重试。"/>}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={() => setDeferred(true)} disabled={saving}>稍后阅读</Button>
        <Button onClick={() => void acknowledge()} disabled={saving}>{saving ? <Spinner label="正在保存"/> : "我知道了"}</Button>
      </div>
    </div>
  </Dialog>;
}

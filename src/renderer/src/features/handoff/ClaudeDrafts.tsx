import { Navigate, Route, Routes } from 'react-router';
import { AskScreen } from './ask/AskScreen';
import { DraftPage } from './inbox/DraftPage';
import { Inbox } from './inbox/Inbox';
import './style.css';

export function ClaudeDrafts() {
  return (
    <Routes>
      <Route index element={<Inbox />} />
      <Route path="ask/:type" element={<AskScreen />} />
      {/* Not a draft with the id "ask". */}
      <Route path="ask" element={<Navigate to="/claude-drafts" replace />} />
      <Route path=":id" element={<DraftPage />} />
      <Route path="*" element={<Navigate to="/claude-drafts" replace />} />
    </Routes>
  );
}

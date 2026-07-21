import { BrowserRouter, Route, Routes } from 'react-router-dom';
import History from './pages/History';
import Home from './pages/Home';
import Share from './pages/Share';
import Tarot from './pages/Tarot';

/** Routes: device '/', '/history', public '/share/:shareId', portrait '/tarot'. */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/history" element={<History />} />
        <Route path="/tarot" element={<Tarot />} />
        <Route path="/share/:shareId" element={<Share />} />
      </Routes>
    </BrowserRouter>
  );
}

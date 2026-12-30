import { MotionConfig } from 'framer-motion';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { MotionProvider } from './context/MotionContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <AuthProvider>
      <MotionProvider>
        <App />
      </MotionProvider>
    </AuthProvider>
  </MotionConfig>
);

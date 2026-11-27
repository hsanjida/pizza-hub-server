import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (!getApps().length) {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  const projectId = process.env.FIREBASE_PROJECT_ID;

  if (serviceAccountJson) {
    try {
      const serviceAccount = JSON.parse(serviceAccountJson);
      initializeApp({
        credential: cert(serviceAccount),
      });
    } catch (error) {
      console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT JSON:', error);
      if (projectId) {
        initializeApp({ projectId });
      }
    }
  } else if (projectId) {
    initializeApp({ projectId });
  } else {
    console.warn('Firebase Admin not configured: set FIREBASE_PROJECT_ID or FIREBASE_SERVICE_ACCOUNT in .env');
  }
}

export const isFirebaseConfigured = () => getApps().length > 0;
export const verifyFirebaseToken = (idToken: string) => getAuth().verifyIdToken(idToken);

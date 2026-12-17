import { supabase } from '../lib/supabaseClient';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function isSubscribedToPriorityPush(): Promise<boolean> {
  if (!isPushSupported()) {
    return getNotificationPermission() === 'granted';
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) return true;
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
    if (!metaEnv?.VITE_VAPID_PUBLIC_KEY) {
      return getNotificationPermission() === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

export async function showLocalPriorityNotification(title: string, body: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `priority-${Date.now()}`,
      });
      return;
    }
    new Notification(title, { body, icon: '/pwa-192x192.png' });
  } catch {
    // Ignore if blocked by OS/browser
  }
}

export async function subscribeToPriorityPush(userId: string): Promise<{
  subscribed: boolean;
  message: string;
  error?: string;
}> {
  if (!isPushSupported()) {
    return {
      subscribed: false,
      message: '',
      error: 'Push notifications are not supported on this browser.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      subscribed: false,
      message: '',
      error: 'Notification permission was denied. Enable it in browser settings.',
    };
  }

  const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
  const vapidPublicKey = metaEnv?.VITE_VAPID_PUBLIC_KEY;
  if (!vapidPublicKey) {
    return {
      subscribed: true,
      message: 'Phone alerts enabled! (Add VITE_VAPID_PUBLIC_KEY later for closed-app background push.)',
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
    }

    const p256dh = arrayBufferToBase64(sub.getKey('p256dh'));
    const auth = arrayBufferToBase64(sub.getKey('auth'));

    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: sub.endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent.slice(0, 200),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,endpoint' }
    );

    if (error) {
      return { subscribed: false, message: '', error: error.message };
    }

    return {
      subscribed: true,
      message: 'Phone push alerts enabled — you will be notified even when the app is closed.',
    };
  } catch (err: any) {
    return {
      subscribed: false,
      message: '',
      error: err?.message || 'Could not subscribe to push notifications.',
    };
  }
}

export async function unsubscribeFromPriorityPush(userId: string): Promise<{ error?: string }> {
  if (!isPushSupported()) return {};
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', endpoint);
    }
    return {};
  } catch (err: any) {
    return { error: err?.message || 'Could not disable push notifications.' };
  }
}

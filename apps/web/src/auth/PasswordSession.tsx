import { Alert, Button, Form, Input, Modal, Spin } from 'antd';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { setUsername as setDesignerUsername } from '@lowcode/form-designer/utils/collab';
import { requestJSON } from '../api/errors';

const url = '/platform-api/api/auth/';
const UsernameContext = createContext<string | null>(null);

export function useSessionUsername() {
  return useContext(UsernameContext);
}

interface Session {
  mode: 'password' | 'demo';
  username: string | null;
}

export function PasswordSession({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [lastUser, setLastUser] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<{ username: string; password: string }>();

  const activate = useCallback((username: string) => {
    try {
      setDesignerUsername(username);
    } catch {
      // Cookie-backed authentication still works when local storage is unavailable.
    }
    setLastUser(username);
    setExpired(false);
    setSession({ mode: 'password', username });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const current = await requestJSON<Session>(url + 'session');
      if (current.username) activate(current.username);
      else setSession(current);
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    }
  }, [activate]);

  useEffect(() => {
    void refresh();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [refresh]);

  useEffect(() => {
    if (session?.mode !== 'password') return;
    const invalidate = () => {
      form.setFieldValue('username', lastUser);
      setSession((current) => (current ? { ...current, username: null } : current));
      setExpired(true);
    };
    window.addEventListener('platform-session-expired', invalidate);
    return () => window.removeEventListener('platform-session-expired', invalidate);
  }, [form, lastUser, session?.mode]);

  async function login(values: { username: string; password: string }) {
    setSubmitting(true);
    setError('');
    try {
      const result = await requestJSON<{ username: string }>(url + 'login', {
        method: 'POST',
        body: values,
      });
      activate(result.username);
      form.resetFields();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  }

  async function logout() {
    try {
      await requestJSON(url + 'logout', { method: 'POST' });
      setLastUser(null);
      setExpired(false);
      setSession({ mode: 'password', username: null });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  if (!session && !unavailable) return <Spin fullscreen aria-label="正在检查登录状态" />;

  const showLogin = session?.mode === 'password' && !session.username;
  return (
    <>
      {session?.username && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 12,
            padding: '4px 16px',
          }}
        >
          <span>已登录：{session.username}</span>
          <Button size="small" onClick={() => void logout()}>
            退出登录
          </Button>
        </div>
      )}
      {unavailable && (
        <Alert
          type="warning"
          message="无法检查登录状态"
          action={<Button onClick={() => void refresh()}>重试</Button>}
        />
      )}
      {error && !showLogin && <Alert type="error" message={error} showIcon />}
      {(!showLogin || lastUser) && (
        <UsernameContext.Provider key={lastUser ?? 'demo'} value={lastUser}>
          {children}
        </UsernameContext.Provider>
      )}
      <Modal
        open={showLogin}
        title={expired ? '登录已过期，请重新登录' : '账号登录'}
        closable={false}
        keyboard={false}
        maskClosable={false}
        footer={null}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={(values) => void login(values)}>
          {error && <Alert type="error" message={error} showIcon />}
          <Form.Item
            label="账号"
            name="username"
            rules={[{ required: true, message: '请输入账号' }]}
          >
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item
            label="密码"
            name="password"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={submitting}>
            登录
          </Button>
        </Form>
      </Modal>
    </>
  );
}

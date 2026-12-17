import { apiRequest } from '@/lib/api/api-client';
import { parseNoContent } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';
import {
  type AuthSession,
  parseAuthSession,
  parseSessionUser,
  type SessionUser,
} from '@/lib/auth/session-types';

/**
 * Calls of the authentication and account endpoints (API-02..API-08). Bodies carry exactly the
 * fields the API accepts; it rejects anything else with 400.
 */

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  email: string;
  phone: string;
  fullName: string;
  password: string;
}

export interface ProfileChanges {
  fullName?: string;
  phone?: string;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

export function login(input: LoginInput): Promise<AuthSession> {
  return apiRequest('/auth/login', { method: 'POST', body: input, parse: parseAuthSession });
}

export function register(input: RegisterInput): Promise<AuthSession> {
  return apiRequest('/auth/register', { method: 'POST', body: input, parse: parseAuthSession });
}

export function logout(): Promise<undefined> {
  return apiRequest('/auth/logout', { method: 'POST', parse: parseNoContent });
}

export function fetchProfile(signal?: AbortSignal): Promise<SessionUser> {
  return authorizedRequest('/me', { parse: parseSessionUser, signal });
}

export function updateProfile(changes: ProfileChanges): Promise<SessionUser> {
  return authorizedRequest('/me', { method: 'PATCH', body: changes, parse: parseSessionUser });
}

export function changePassword(input: PasswordChange): Promise<AuthSession> {
  return authorizedRequest('/me/password', {
    method: 'PATCH',
    body: input,
    parse: parseAuthSession,
  });
}

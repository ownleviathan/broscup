import React, { useState } from 'react';
import { X, UserPlus, Mail, Key, User, Eye, EyeOff, Loader2 } from 'lucide-react';
import { StringsDict } from '../../types/tournament';
import { authService } from '../../services/authService';

interface AdminAddUserModalProps {
  onClose: () => void;
  onUserCreated: (newUser: { id: string; email: string; nickname: string }) => void;
  L?: StringsDict;
}

export const AdminAddUserModal: React.FC<AdminAddUserModalProps> = ({
  onClose,
  onUserCreated,
  L
}) => {
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanNick = nickname.trim();
    const cleanPass = password.trim();

    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
      setError('Por favor, ingresa un correo electrónico válido.');
      return;
    }

    if (!cleanNick || cleanNick.length < 2) {
      setError('El apodo/nickname debe tener al menos 2 caracteres.');
      return;
    }

    if (!cleanPass || cleanPass.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const res = await authService.adminCreateUser(cleanEmail, cleanPass, cleanNick);
      onUserCreated(res);
      onClose();
    } catch (err: any) {
      console.error('Error creating user as admin:', err);
      const msg = err?.message || '';
      if (msg.includes('email_already_exists') || msg.includes('User already registered')) {
        setError('Ya existe un usuario registrado con este correo electrónico.');
      } else if (msg.includes('nickname_already_taken')) {
        setError('Ya existe un usuario con este nickname en la plataforma.');
      } else if (msg.includes('password_too_short')) {
        setError('La contraseña es demasiado corta (mínimo 6 caracteres).');
      } else if (msg.includes('email_invalid')) {
        setError('El correo electrónico no es válido.');
      } else {
        setError(err?.message || 'No se pudo crear el usuario. Revisa los datos.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="bottom-sheet"
        style={{ maxWidth: '440px' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 20px 14px',
            borderBottom: '1px solid var(--color-divider)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <UserPlus size={20} color="var(--color-accent)" />
            <div>
              <div style={{ font: '800 17px var(--font-heading)' }}>
                {L?.adminAddUser || 'Agregar nuevo usuario'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-neutral-600)', marginTop: '2px' }}>
                {L?.adminAddUserSub || 'Ingresa el correo, nickname y contraseña para el nuevo usuario.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-secondary"
            style={{ width: '32px', height: '32px', padding: 0 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {error && (
            <div
              style={{
                padding: '10px 14px',
                background: '#fee2e2',
                color: '#b91c1c',
                borderRadius: '4px',
                fontSize: '13px',
                borderLeft: '4px solid #ef4444'
              }}
            >
              {error}
            </div>
          )}

          {/* Email Field */}
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
              <Mail size={14} style={{ color: 'var(--color-accent)' }} />
              <span>{L?.adminUserEmail || 'Correo electrónico'} *</span>
            </label>
            <input
              type="email"
              className="input"
              style={{ minHeight: '44px' }}
              placeholder="ejemplo@usuario.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
              autoFocus
              required
            />
          </div>

          {/* Nickname Field */}
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
              <User size={14} style={{ color: 'var(--color-accent)' }} />
              <span>{L?.adminUserNick || 'Nickname / Apodo'} *</span>
            </label>
            <input
              type="text"
              className="input"
              style={{ minHeight: '44px' }}
              placeholder="MiNickGamer"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              disabled={loading}
              required
            />
          </div>

          {/* Password Field */}
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
              <Key size={14} style={{ color: 'var(--color-accent)' }} />
              <span>{L?.adminUserPass || 'Contraseña (mínimo 6 caracteres)'} *</span>
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                className="input"
                style={{ minHeight: '44px', width: '100%', paddingRight: '42px' }}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
              />
              <button
                type="button"
                className="btn btn-ghost"
                style={{
                  position: 'absolute',
                  right: '6px',
                  padding: '6px',
                  border: 'none',
                  color: 'var(--color-neutral-600)'
                }}
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '6px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: '44px' }}
              onClick={onClose}
              disabled={loading}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: '44px', gap: '8px' }}
              disabled={loading}
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
              <span>{loading ? 'Creando...' : 'Crear Usuario'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useProfile } from '../../hooks/useProfile';
import { LoginView } from './LoginView';
import { SetupProfileView } from './SetupProfileView';

interface AuthGuardProps {
  children: React.ReactNode;
  onCancel: () => void;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({ children, onCancel }) => {
  const { user, loading: authLoading } = useAuth();
  const { profile, loading: profileLoading } = useProfile();

  if (authLoading) {
    return (
      <div className="flex-1 w-full min-h-[calc(100dvh-6rem)] md:min-h-[calc(100vh-theme(spacing.16))] flex items-center justify-center p-4">
        <div className="animate-pulse flex flex-col items-center my-auto">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin"></div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onBack={onCancel} />;
  }

  if (profileLoading) {
    return (
      <div className="flex-1 w-full min-h-[calc(100dvh-6rem)] md:min-h-[calc(100vh-theme(spacing.16))] flex items-center justify-center p-4">
        <div className="animate-pulse flex flex-col items-center my-auto">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin"></div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <SetupProfileView onComplete={() => {}} onCancel={onCancel} />;
  }

  return <>{children}</>;
};

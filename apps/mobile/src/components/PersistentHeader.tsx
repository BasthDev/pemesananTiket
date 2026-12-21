import React from 'react';
import GradientHeader from './GradientHeader';
import { useHeaderConfig } from '../lib/header';

export default function PersistentHeader() {
  const config = useHeaderConfig();
  if (!config) return null;

  return (
    <GradientHeader
      title={config.title}
      subtitle={config.subtitle}
      avatarText={config.avatarText}
      avatarUrl={config.avatarUrl}
      onAvatarPress={config.onAvatarPress}
      leading={config.leading}
      trailing={config.trailing}
    />
  );
}

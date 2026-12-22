import React from 'react';
import GradientHeader from './GradientHeader';
import { useHeaderEntry } from '../lib/header';

export default function PersistentHeader() {
  const entry = useHeaderEntry();
  if (!entry?.config) return null;
  const config = entry.config;

  return (
    <GradientHeader
      animationKey={entry.id}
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

import * as ImageManipulator from 'expo-image-manipulator';
import { apiRequest, apiUpload } from '../lib/apiClient';

export interface UserProfile {
  user_id: string;
  full_name: string;
  username: string | null;
  bio: string;
  avatar_url: string;
  birth_date: string | null;
  age: number | null;
  gender: string;
  phone: string;
  extra: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ProfileResponse {
  auth: {
    id: string;
    email: string;
    role: string;
  };
  profile: UserProfile;
}

export type UpdateProfilePayload = Partial<
  Omit<UserProfile, 'user_id' | 'created_at' | 'updated_at'>
>;

async function compressAvatar(localUri: string): Promise<string> {
  try {
    const rendered = await ImageManipulator.manipulateAsync(
      localUri,
      [{ resize: { width: 800 } }],
      {
        compress: 0.78,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    return rendered.uri;
  } catch {
    return localUri;
  }
}

export const UserService = {
  getProfile: () => apiRequest<ProfileResponse>('/profile'),

  updateProfile: (payload: UpdateProfilePayload) =>
    apiRequest<UserProfile>('/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  async uploadAvatar(localUri: string): Promise<UserProfile> {
    const compressedUri = await compressAvatar(localUri);
    const formData = new FormData();
    formData.append('avatar', {
      uri: compressedUri,
      name: `avatar_${Date.now()}.jpg`,
      type: 'image/jpeg',
    } as unknown as Blob);

    return apiUpload<UserProfile>('/profile/avatar', formData);
  },
};

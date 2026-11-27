import { supabase } from '../lib/supabase';
import { UserProfile } from '../models/social';

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (%, _, \) so user input is matched literally.
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export async function searchUsers(usernameQuery: string): Promise<UserProfile[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('Not authenticated');

  const trimmed = usernameQuery.trim();
  if (!trimmed) return [];
  const escapedQuery = escapeLikePattern(trimmed);

  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, avatar_url')
    .ilike('username', `%${escapedQuery}%`)
    .neq('id', session.user.id)
    .limit(10);

  if (error) throw error;
  return data as UserProfile[];
}

export async function sendFriendRequest(addresseeId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('Not authenticated');

  const { error } = await supabase
    .from('friendships')
    .insert({
      requester_id: session.user.id,
      addressee_id: addresseeId,
    });

  if (error) {
    if (error.code === '23505') {
      throw new Error('Zaproszenie zostało już wysłane lub jesteście znajomymi.');
    }
    throw error;
  }
}

export async function respondToRequest(friendshipId: string, accept: boolean): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .update({ status: accept ? 'accepted' : 'declined' })
    .eq('id', friendshipId);

  if (error) throw error;
}

export async function removeFriend(friendshipId: string): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .delete()
    .eq('id', friendshipId);

  if (error) throw error;
}

export interface FriendData {
  friendshipId: string;
  status: 'pending' | 'accepted' | 'declined';
  isRequester: boolean;
  profile: UserProfile;
}

interface FriendshipRow {
  id: string;
  status: 'pending' | 'accepted' | 'declined';
  requester_id: string;
  addressee_id: string;
  requester: UserProfile;
  addressee: UserProfile;
}

export async function getFriends(): Promise<FriendData[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('Not authenticated');

  const userId = session.user.id;

  // We need to fetch both sides: where we are the requester OR the addressee
  const { data, error } = await supabase
    .from('friendships')
    .select(`
      id,
      status,
      requester_id,
      addressee_id,
      requester:profiles!requester_id(id, username, avatar_url),
      addressee:profiles!addressee_id(id, username, avatar_url)
    `)
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

  if (error) throw error;

  const rows = (data || []) as unknown as FriendshipRow[];
  return rows.map((row) => {
    const isRequester = row.requester_id === userId;
    const profile = isRequester ? row.addressee : row.requester;
    
    return {
      friendshipId: row.id,
      status: row.status,
      isRequester,
      profile
    };
  });
}

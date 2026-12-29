import React from 'react';
import { View, Text, StyleSheet, StyleProp, TextStyle } from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons/static';

// Who is serving a table, from getTableStatus: the waiter who last sent items to it.
export interface ServingWaiter {
  id: string;
  displayName: string; // email prefix for now (mooji.dev@gmail.com -> mooji.dev)
  isMe: boolean;
}

export function servingWaiterLabel(waiter: ServingWaiter): string {
  return waiter.isMe ? 'You' : waiter.displayName;
}

interface ServingWaiterTagProps {
  waiter: ServingWaiter;
  color: string;
  iconSize?: number;
  textStyle?: StyleProp<TextStyle>;
}

/** A person icon and the serving waiter's name ("You" for yourself), cut with "…" when long. */
export default function ServingWaiterTag({ waiter, color, iconSize = 14, textStyle }: ServingWaiterTagProps) {
  return (
    <View style={styles.row}>
      <Ionicons name="person-outline" size={iconSize} color={color} />
      <Text style={[styles.name, { color }, textStyle]} numberOfLines={1} ellipsizeMode="tail">
        {servingWaiterLabel(waiter)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
  },
  name: {
    flexShrink: 1,
  },
});

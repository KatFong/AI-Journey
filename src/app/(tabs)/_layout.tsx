import { Tabs } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { C } from '@/theme/tokens';

function Icon({ glyph, focused }: { glyph: string; focused: boolean }) {
  return (
    <Text style={[styles.icon, { color: focused ? C.ink : C.textFaint }]} allowFontScaling={false}>
      {glyph}
    </Text>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          backgroundColor: C.card,
          borderTopColor: C.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: Platform.OS === 'ios' ? 84 : 64,
          paddingTop: 10,
        },
        sceneStyle: { backgroundColor: C.bg },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: '首頁',
          tabBarIcon: ({ focused }) => <Icon glyph="⌂" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="ideas"
        options={{
          title: '想法',
          tabBarIcon: ({ focused }) => <Icon glyph="◍" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我',
          tabBarIcon: ({ focused }) => <Icon glyph="☺" focused={focused} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { fontSize: 26, lineHeight: 30 },
});

/** 圖示暫用字元佔位 —— 之後換返參考圖嘅 屋 / 燈泡 / 人像 SVG。 */
function _iconTodo() {}
void _iconTodo;

import { Tabs } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { CaptureFab } from '@/components/CaptureFab';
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
    <View style={styles.root}>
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
          name="todos"
          options={{
            title: '待辦',
            tabBarIcon: ({ focused }) => <Icon glyph="☑" focused={focused} />,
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
      <CaptureFab />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  icon: { fontSize: 26, lineHeight: 30 },
});

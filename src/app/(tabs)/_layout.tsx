import { Tabs } from 'expo-router';
import { Keyboard, Platform, StyleSheet } from 'react-native';

import { CaptureTabButton } from '@/components/CaptureTabButton';
import { Icon } from '@/components/Icon';
import { C } from '@/theme/tokens';

export default function TabsLayout() {
  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          Keyboard.dismiss();
        },
      }}
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          backgroundColor: C.card,
          borderTopColor: C.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: Platform.OS === 'ios' ? 88 : 68,
          paddingTop: 8,
        },
        sceneStyle: { backgroundColor: C.bg },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: '首頁',
          tabBarIcon: ({ focused }) => (
            <Icon name="home" size={24} color={focused ? C.ink : C.textFaint} />
          ),
        }}
      />
      <Tabs.Screen
        name="ideas"
        options={{
          title: '想法',
          tabBarIcon: ({ focused }) => (
            <Icon name="zap" size={24} color={focused ? C.ink : C.textFaint} />
          ),
        }}
      />
      <Tabs.Screen
        name="compose"
        options={{
          title: '新增',
          tabBarButton: () => <CaptureTabButton />,
        }}
      />
      <Tabs.Screen
        name="todos"
        options={{
          title: '待辦',
          tabBarIcon: ({ focused }) => (
            <Icon name="check-square" size={24} color={focused ? C.ink : C.textFaint} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我',
          tabBarIcon: ({ focused }) => (
            <Icon name="user" size={24} color={focused ? C.ink : C.textFaint} />
          ),
        }}
      />
    </Tabs>
  );
}

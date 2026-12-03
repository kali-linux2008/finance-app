// De vier hoofdtabs met de zwevende navigatiebalk. Een tab-wissel speelt de inschuif-animatie af.
import { View } from 'react-native';
import { NavBar } from '../components/NavBar';
import { ScreenIn } from '../components/motion';
import { useApp, useColors } from '../state/app';
import { Activity } from './Activity';
import { Goals } from './Goals';
import { Overview } from './Overview';
import { Portfolio } from './Portfolio';

export function Tabs() {
  const c = useColors();
  const { tab } = useApp();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScreenIn key={tab}>
        {tab === 'overview' ? <Overview /> : null}
        {tab === 'portfolio' ? <Portfolio /> : null}
        {tab === 'goals' ? <Goals /> : null}
        {tab === 'activity' ? <Activity /> : null}
      </ScreenIn>
      <NavBar />
    </View>
  );
}

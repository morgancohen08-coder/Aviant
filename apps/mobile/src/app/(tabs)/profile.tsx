import type { TitleStyle } from '@airspace/core';
import { crownTitle } from '@airspace/core';
import { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { APP_NAME, colors } from '../../brand';
import { Button, Card, ErrorText, Field, H, P, Screen, Segmented } from '../../components/ui';
import { supabase } from '../../lib/supabase';

export default function Profile() {
  const [name, setName] = useState('');
  const [home, setHome] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [style, setStyle] = useState<TitleStyle>('neutral');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    supabase.from('profiles').select('display_name, home_airport, competitive_opt_in, title_style').single().then(({ data }) => {
      if (!data) return;
      setName(data.display_name); setHome(data.home_airport ?? ''); setOptIn(data.competitive_opt_in); setStyle(data.title_style);
    });
  }, []);

  const save = async () => {
    setError(''); setSaved(false);
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles')
      .update({ display_name: name.trim(), home_airport: home.trim().toUpperCase() || null, competitive_opt_in: optIn, title_style: style })
      .eq('id', u.user!.id);
    if (e) setError(e.message); else setSaved(true);
  };

  const deleteAccount = async () => {
    const { error: e } = await supabase.rpc('delete_my_account');
    if (e) setError(e.message); else await supabase.auth.signOut();
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Card>
          <H>Your profile</H>
          <Field label="Display name (shown on boards)" value={name} onChangeText={setName} />
          <Field label="Home airport (e.g. CYBW)" value={home} onChangeText={setHome} autoCapitalize="characters" />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 8 }}>
            <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Show me on the competitive map and boards</Text>
            <Switch accessibilityLabel="Show me on the competitive map and boards" value={optIn} onValueChange={setOptIn} />
          </View>
          <P muted>Off by default. Your tracks and registrations are never shown to anyone.</P>
          <Text style={{ fontSize: 13, color: colors.muted, marginTop: 12 }}>How your titles read</Text>
          <Segmented value={style} onChange={setStyle} options={(['king', 'queen', 'neutral'] as const).map((v) => ({ value: v, label: [1, 2, 3].map((p) => crownTitle(p, v)).join(' / ') }))} />
          <ErrorText>{error}</ErrorText>
          {saved ? <P muted>Saved.</P> : null}
          <Button testID="save-profile" title="Save" onPress={save} />
        </Card>
        <Card>
          <H>About {APP_NAME}</H>
          <P muted>A game only: not for navigation and not an official logbook. Nothing to do in the cockpit; upload after you land.</P>
          <P muted>Airport data: OurAirports (public domain). Contains data provided by the Government of Canada (Transport Canada, Canadian Civil Aircraft Register); not endorsed by the Government of Canada. US aircraft data: FAA. Map data from the map style's providers.</P>
        </Card>
        <Card>
          <Button title="Sign out" kind="plain" onPress={() => supabase.auth.signOut()} />
          {confirmDelete
            ? <Button title="Yes, delete my account and every flight" kind="danger" onPress={deleteAccount} />
            : <Button title="Delete account" kind="danger" onPress={() => setConfirmDelete(true)} />}
        </Card>
      </ScrollView>
    </Screen>
  );
}

import { createContext, useContext, useState } from 'react';
import type { Dispatch, PropsWithChildren, SetStateAction } from 'react';
import type { PhoneGrant } from '../phone-otp';

type Session = {
  phone: string;
  setPhone: Dispatch<SetStateAction<string>>;
  grant: PhoneGrant | undefined;
  setGrant: Dispatch<SetStateAction<PhoneGrant | undefined>>;
};
const Context = createContext<Session | null>(null);
export function ReportSession({ children }: PropsWithChildren) {
  const [phone, setPhone] = useState('');
  const [grant, setGrant] = useState<PhoneGrant>();
  return <Context.Provider value={{ phone, setPhone, grant, setGrant }}>{children}</Context.Provider>;
}
export function useReportSession() {
  const session = useContext(Context);
  if (!session) throw new Error('ReportSession is missing.');
  return session;
}

import { useState } from 'react';
import { Outlet } from 'react-router';

import { AuthLayout, Notice, PhoneIcon } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useScreenTitle } from '../frame/screenTitle';

const carriedOnKey = 'memorylab-phone-browser';

// Android's browsers leave "Mobile" out on a tablet, and an iPad never says "iPhone".
const onPhone = () => /iPhone|iPod|Android.*Mobile/.test(navigator.userAgent);

function carriedOnBefore() {
  try {
    return localStorage.getItem(carriedOnKey) === 'true';
  } catch {
    return false;
  }
}

function rememberCarryingOn() {
  try {
    localStorage.setItem(carriedOnKey, 'true');
  } catch {
    // Without storage, the next visit says it again.
  }
}

/** Says once in a phone's browser that the phone app works best, before opening the signed-in screens. */
export function PhoneBrowser() {
  const [open, setOpen] = useState(() => !onPhone() || carriedOnBefore());
  if (open) return <Outlet />;
  return (
    <BestInTheApp
      carryOn={() => {
        rememberCarryingOn();
        setOpen(true);
      }}
    />
  );
}

function BestInTheApp({ carryOn }: { carryOn: () => void }) {
  useScreenTitle('Phone app');
  return (
    <AuthLayout footer={false}>
      <Notice tone="accent" icon={<PhoneIcon />} title="Memory Lab works best in the phone app">
        <WhereToGetIt />
        <p className="ml-signin-text">You can carry on here, but this site is made for computers, so some screens will be a tight fit.</p>
        <Button className="ml-signin-wide" size="lg" variant="primary" onClick={carryOn}>
          Carry on in the browser
        </Button>
      </Notice>
    </AuthLayout>
  );
}

function WhereToGetIt() {
  return <p className="ml-signin-text">The app is coming to the App Store and Google&nbsp;Play.</p>;
}

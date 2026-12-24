import { Icon, type IconName } from "../icons/Icon";

/** What a swiped row reveals behind it: the icon and the one word of the action, the same everywhere a row can be swiped. */
export function SwipeBack({ icon, label }: { readonly icon: IconName; readonly label: string }) {
  return (
    <>
      <Icon name={icon} />
      <span>{label}</span>
    </>
  );
}

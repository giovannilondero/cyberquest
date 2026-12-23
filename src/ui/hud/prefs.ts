// HUD preferences that the settings panel can change during a mission.
// The session owns the profile; the HUD reads these live values every frame.
export const hudPrefs = {
  /** "Numeri di danno": floating damage numbers. */
  numbers: true,
  /** Short vibrations on touch devices, tied to "Vibrazione camera". */
  haptics: true,
}

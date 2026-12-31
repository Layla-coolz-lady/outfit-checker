# outfit-checker
a little system to design my outfits, with a track of all my clothes and jewlry

## Firestore image sync

Image data is saved in per-image Firestore documents so signed-in users can load it on other devices without Firebase Storage. Large images are resized and compressed to stay under Firestore's 1 MiB document limit. Existing photos are uploaded when a signed-in device that still has their local copies syncs. Merge the `closet-sync` rules from [firestore.rules](./firestore.rules) into the project's existing Firestore rules and publish them; preserve any unrelated rules. Firestore's free usage limits still apply.

The account menu includes **Save to account** to immediately wait for the current device's changes to finish syncing. Its status message confirms success or reports a save error.

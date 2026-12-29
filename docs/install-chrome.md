Installing Nobody Asked
=======================

When a YouTube ad starts, this mutes it, covers it with a one-line joke, refreshes the page and puts you back where you were. If the ad is still there, it tries again, up to 40 times. After that it keeps the ad covered.

There's no AI inside and no account, and it sends nothing by itself.

Already have it? Don't install it again. Go to "Updating to a newer version", near the end.


Before you start
----------------

- You need a computer (Windows, Mac or Linux) with an up-to-date Google Chrome. It doesn't work on phones.
- If you use an ad blocker, Brave or YouTube Premium, you'll see no ads, so there's nothing for it to do. It won't take it personally.
- It deals with ads that play in the video itself on youtube.com. Banners, sponsored tiles, videos on other sites, YouTube Music and sponsor messages inside a video are left alone.
- YouTube's help pages say that blocking ads goes against its terms, and that it may stop videos from playing for people who keep doing it. Its terms also let it suspend an account for a serious or repeated breach. We don't know whether YouTube counts this as ad blocking. Only use it if you're comfortable with that.


Install (a few minutes)
-----------------------

1. Move the zip file you downloaded to a place you'll keep, such as Documents. Chrome reads the extension from there every time it starts, so don't choose a folder you clean out.
2. Unzip it. On Windows, right-click the zip, choose "Extract All" and then "Extract". On a Mac, double-click it (Safari may have unzipped it for you already). On Linux, or with a program such as 7-Zip, extract it into a new folder of its own, so that its files don't end up between yours. You get a folder with the same name as the zip. Opening the zip to look inside isn't enough.
3. In Chrome, type  chrome://extensions  in the address bar and press Enter.
4. Switch on "Developer mode", at the top right.
5. Click "Load unpacked". Click once on the folder you unzipped, and press "Select Folder" ("Select" on a Mac). If you went into the folder, Windows shows you only one called "icons", because that window leaves out files. That's fine. Leave "icons" alone and press the button.
6. Click the puzzle-piece icon next to the address bar, and pin "Nobody Asked". (Its full name is longer: "Nobody Asked: ad dodger for YouTube™".)

If Chrome says the manifest file is missing, it was another folder. It's the one with HOW-TO-INSTALL.txt in it. If you find that file among your own things, unzip again into a new folder, and use that.

From now on, don't move or rename that folder. Chrome would think the extension is gone.

A welcome page opens by itself. Press "Play the demo" to see what it looks like.

Did you already have YouTube open? Reload those tabs once (F5, or Cmd+R on a Mac). It only joins pages that load after you install it.


What to expect
--------------

- The icon says ON, and later shows how many ads it has dodged.
- Not every video has an ad, so it can be quiet for a while. Enjoy it.
- The page refreshes 3 to 5 seconds after an ad starts, once you've had time to read the joke. There's still a wait: your video is usually back in ten to fifteen seconds.
- To watch an ad, press "Let this one play" on the cover before the page refreshes. The page doesn't refresh while the keyboard is on that button. You can also choose "Let the next ad play" in the toolbar popup beforehand.
- In full screen the ad is muted and covered, not refreshed, so you stay in full screen. YouTube's Skip button shows through the cover when there is one. You can change this in Settings, under "In full screen".
- If you've scrolled down and less than half of the video is in view, the ad is only muted and covered, so you keep your place. The cover says "It refreshes when you scroll back up." That refresh takes the page to the top.
- If you're typing anything, whether it's a search, a comment or a chat message, an ad that starts then is only muted and covered. It stays that way until the ad break is over, even if you stop typing. After that, ads are dodged as usual.
- A comment, a reply or a chat message you've started counts for as long as it's there. A search counts until about ten seconds after your last key, or until you click out of the box.
- If you reload the page yourself, the video starts wherever YouTube starts it. This only puts you back after its own refreshes.
- In Incognito it only runs if you allow it. In chrome://extensions, press "Details" on the Nobody Asked card, and turn on "Allow in Incognito". Reload open tabs afterwards. Ads there are dodged, but never counted. ("Work in Incognito" in Settings takes you to the same page.)
- Chrome may ask you to "disable developer mode extensions" when it starts. Choose to keep it.


Make it yours
-------------

- "Mute and cover" never refreshes the page. The ad is muted and hidden until it ends by itself. You'll find it in Settings, "What It Does", "When an ad shows". It suits you if you only use the keyboard. It should be easier with a screen reader too, though we haven't tried one yet. You wait as long as the ad lasts, and it's counted as covered, not as dodged.
- "Light or dark" in Settings changes the settings page, the popup and the welcome page. They're light until you choose. The cover on YouTube is always dark.
- "Roasts" in Settings is where the jokes live. There are six packs of them, and you can write your own.
- No mouse? In chrome://extensions/shortcuts, under Nobody Asked, give "Activate the extension" a key of your own. That key opens the popup.


If nothing ever happens on YouTube
----------------------------------

- Check that the icon says ON or a number, not OFF. Then reload the YouTube tab.
- If the popup says "It's on, but not in this tab" while you're on YouTube, reload that tab.
- An ad blocker, Brave or YouTube Premium leaves no ads to deal with.


If something broke, or an ad got through
----------------------------------------

1. Click the icon, then "Settings", then "About & Privacy".
2. Press "Copy report" beside "Report a problem". It copies some text with your numbers, your settings, your browser and operating system, and when each of your last ten ads came and what happened to it. It has no video names, no links and nothing about your account.
3. Read it. Then press "Open" beside "Post it on GitHub", and paste it in. (That's github.com/Sugarcane-SK/nobody-asked/issues.) You need a free GitHub account for that. Anybody can read that page.

Does it work well? We'd love to hear that too.

It can stop working whenever YouTube changes its page. If ads are suddenly not noticed at all, please tell us.


Updating to a newer version
---------------------------

This keeps your numbers and settings, whatever version you have now. Don't press "Load unpacked" again. Chrome would take the new folder for a second extension, and that one starts from zero. (Done it already? Remove the one that starts from zero. The other still has your numbers.)

1. Unzip the new zip into a new folder of its own.
2. In chrome://extensions, press "Details" on the Nobody Asked card, and look for "Loaded from". That's the folder to update. If you started with 0.17.1 or older, it's the one called "extension", not the folder around it.
3. If you're writing your own jokes, press "Save pack" now, because step 5 closes the Settings tab.
4. Copy everything from the new folder into that one, and say yes to replacing what's there. You don't have to delete anything first. Don't rename or move that folder.
5. In chrome://extensions, press the round arrow on the Nobody Asked card. Coming from 0.17.2 or older, the card then gets a longer name. It's the same extension. Then reload your YouTube tabs. The popup shows the version number, at the bottom. If it's still the old one, the files went into another folder. Go back to step 2.
6. Delete the new zip and the new folder. Keep the one you updated, even if its name shows an old version.


Removing it
-----------

No hard feelings.

1. In chrome://extensions, find Nobody Asked and click "Remove". Everything it stored in the extension goes with it.
2. Reload any YouTube tabs you have open.
3. After that you can delete the folder you unzipped. Look inside first, in case something of yours is in there. If none of your other extensions need it, switch "Developer mode" off.

YouTube tabs that are still open each keep one small note until you close them. It holds which video was open, your place in it, how the refreshing was going, whether we'd muted it, and which joke you saw last, as a number. It has no titles.


Whose it is
-----------

Copyright (C) 2026 Sugarcane SK. It's free software under the GPL, version 3 or any later one (GPL-3.0-or-later). LICENSE.txt has all of it. The code is at https://github.com/Sugarcane-SK/nobody-asked

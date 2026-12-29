Installing Nobody Asked in Firefox
==================================

When a YouTube ad starts, this mutes it, covers it with a one-line joke, refreshes the page and puts you back where you were. If the ad is still there, it tries again, up to 40 times. After that it keeps the ad covered.

There's no AI inside and no account, and it sends nothing anywhere.

Already have it? Don't install it again. Go to "Updating to a newer version", near the end.


Before you start
----------------

- You need a computer (Windows, Mac or Linux) with Firefox 140 or newer. It doesn't work on phones. To check, open the Firefox menu, then Help, then About Firefox.
- If you use an ad blocker, Brave or YouTube Premium, you'll see no ads, so there's nothing for it to do. It won't take it personally.
- It deals with ads that play in the video itself on youtube.com. Banners, sponsored tiles, videos on other sites, YouTube Music and sponsor messages inside a video are left alone.
- YouTube's help pages say that blocking ads goes against its terms, and that it may stop videos from playing for people who keep doing it. Its terms also let it suspend an account for a serious or repeated breach. We don't know whether YouTube counts this as ad blocking. Only use it if you're comfortable with that.


Install (a few minutes)
-----------------------

1. Move the zip file you downloaded to a place you'll keep, such as Documents.
2. Unzip it. On Windows, right-click the zip, choose "Extract All" and then "Extract". On a Mac, double-click it. On Linux, extract it. Opening the zip to look inside isn't enough.
3. In Firefox, type  about:debugging  in the address bar and press Enter.
4. Click "This Firefox", on the left.
5. Click "Load Temporary Add-on". Open the folder called "extension" inside what you unzipped, and choose the file "manifest.json".
6. Click the puzzle-piece icon next to the address bar, then the cog next to "Nobody Asked", and choose "Pin to Toolbar".

A welcome page opens by itself. Press "Play the demo" to see what it looks like.

Did you already have YouTube open? Reload those tabs once (F5, or Cmd+R on a Mac). It only joins pages that load after you install it.


The one catch: it's temporary
-----------------------------

Firefox removes an add-on installed this way whenever you close Firefox. After a restart, do steps 3 to 5 again. Firefox forgets. It's nothing you said.

Your settings, your numbers, your log and any jokes you wrote may be gone when that happens. Only the jokes can be put back. Before you close Firefox, in Settings:

- Under "Roasts", open "Change my own roast pack" and press "Export as file". Later, "Import from file" brings them back.
- Under "Dodge History", press "Export" beside "Export history" for a copy of the log to keep.

You'll have to choose your settings again.

A copy that stays installed needs Mozilla to sign it. We haven't done that yet.


What to expect
--------------

- The icon says ON, and later shows how many ads it has dodged.
- Not every video has an ad, so it can be quiet for a while. Enjoy it.
- The page refreshes 3 to 5 seconds after an ad starts, once you've had time to read the joke. There's still a wait: in Chrome the video is usually back in ten to fifteen seconds, and we haven't measured it in Firefox.
- To watch an ad, press "Let this one play" on the cover before the page refreshes. The page doesn't refresh while the keyboard is on that button. You can also choose "Let the next ad play" in the toolbar popup beforehand.
- In full screen the ad is muted and covered, not refreshed, so you stay in full screen. YouTube's Skip button shows through the cover when there is one. You can change this in Settings, under "In full screen".
- After a refresh, Firefox may leave the video paused. If it does, press play.
- If you've scrolled down and less than half of the video is in view, the ad is only muted and covered, so you keep your place. The cover says "It refreshes when you scroll back up." That refresh takes the page to the top.
- If you're typing anything, whether it's a search, a comment or a chat message, an ad that starts then is only muted and covered. It stays that way until the ad break is over, even if you stop typing. After that, ads are dodged as usual.
- A comment, a reply or a chat message you've started counts for as long as it's there. A search counts until about ten seconds after your last key, or until you click out of the box.
- If you reload the page yourself, the video starts wherever YouTube starts it. This only puts you back after its own refreshes.
- In private windows it only runs if you allow it. Type  about:addons  in the address bar, click Nobody Asked, and choose "Allow" next to "Run in Private Windows". Ads there are dodged, but never counted.


Make it yours
-------------

- "Mute and cover" never refreshes the page. The ad is muted and hidden until it ends by itself. You'll find it in Settings, "What It Does", "When an ad shows". It suits you if you only use the keyboard. It should be easier with a screen reader too, though we haven't tried one yet. You wait as long as the ad lasts, and it's counted as covered, not as dodged.
- "Light or dark" in Settings changes the settings page, the popup and the welcome page. They're light until you choose. The cover on YouTube is always dark.
- "Roasts" in Settings is where the jokes live. There are six packs of them, and you can write your own.
- No mouse? Pin the icon first. Press Ctrl+L, then Tab until you're on the toolbar buttons, then use the arrow keys to reach Nobody Asked, and press Enter. On a Mac, start with Cmd+L.


If nothing ever happens on YouTube
----------------------------------

- Click the puzzle-piece icon, then the cog next to "Nobody Asked", and check that it's allowed on youtube.com. Then reload the YouTube tab.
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

An add-on installed this way may start again from zero, so save what you want to keep first (see "The one catch").

1. In about:debugging, remove the old one.
2. Unzip the new zip, and load it as above.


Removing it
-----------

No hard feelings.

1. In about:debugging, click "This Firefox", find Nobody Asked and click "Remove". Closing Firefox does the same.
2. Reload any YouTube tabs you have open.
3. After that you can delete the folder you unzipped.

YouTube tabs that are still open each keep one small note until you close them. It holds which video was open, your place in it, how the refreshing was going, whether we'd muted it, and which joke you saw last, as a number. It has no titles.


Whose it is
-----------

Copyright (C) 2026 Sugarcane SK. It's free software under the GPL, version 3 or any later one (GPL-3.0-or-later). LICENSE.txt has all of it. The code is at https://github.com/Sugarcane-SK/nobody-asked

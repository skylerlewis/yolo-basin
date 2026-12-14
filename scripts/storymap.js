// Start fetching the CSV inputs in parallel right away, rather than one after
// another once the page has finished loading
const csvRequests = ['Options', 'Chapters', 'Galleries', 'Birds'].map(function(name) {
  return $.get('csv/' + name + '.csv');
});

$(window).on('load', function() {

  const documentSettings = {};

  // Some constants, such as default settings
  const MAX_ZOOM = 16;

  // Get preferences from query string
  const queryString = window.location.search;
  const urlParams = new URLSearchParams(queryString);

  // Force retina display with ?retina or ?retina=true (but not ?retina=false)
  const DETECT_RETINA = urlParams.has('retina') && urlParams.get('retina') !== 'false';

  // Once all CSV inputs have arrived, parse them and build the map
  $.when.apply($, csvRequests).done(function(options, chapters, galleries, birds) {
    // with multiple requests, each argument is [data, statusText, jqXHR]
    initMap(
      $.csv.toObjects(options[0]),
      $.csv.toObjects(chapters[0]),
      $.csv.toObjects(galleries[0]),
      $.csv.toObjects(birds[0])
    );
  }).fail(function(jqxhr, status, err) {
    console.error('Failed to load CSV inputs', status, err);
  });

  /**
  * Reformulates documentSettings as a dictionary, e.g.
  * {"webpageTitle": "Leaflet Boilerplate", "infoPopupText": "Stuff"}
  */
  function createDocumentSettings(settings) {
    for (let i = 0; i < settings.length; i++) {
      const setting = settings[i];
      documentSettings[setting.Setting] = setting.Customize;
    }
  }

  /**
   * Returns the value of a setting s
   * getSetting(s) is equivalent to documentSettings[constants.s]
   */
  function getSetting(s) {
    return documentSettings[constants[s]];
  }

  /**
   * Returns the value of setting named s from constants.js
   * or def if setting is either not set or does not exist
   * Both arguments are strings
   * e.g. trySetting('_authorName', 'No Author')
   */
  function trySetting(s, def) {
    const val = getSetting(s);
    if (!val || (typeof val === 'string' && val.trim() === '')) { return def; }
    return val;
  }

  /**
   * Loads the basemap and adds it to the map
   */
  function addBaseMap() {
    // ESRI basemap for global/regional scale
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '© Esri',
      minZoom: 0,
      maxZoom: 11,
      transparency: true,
      opacity: 0.5,
      detectRetina: DETECT_RETINA,
    }).addTo(map);
     // NAIP imagery for finer detail
    L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', {
      attribution: '© USGS',
      minZoom: DETECT_RETINA ? (L.Browser.retina ? 11 : 12) : 12,
      maxZoom: 20,
      maxNativeZoom: DETECT_RETINA ? (L.Browser.retina ? 15 : 16) : 16,
      transparency: true,
      opacity: 0.6,
      detectRetina: DETECT_RETINA,
    }).addTo(map);

  }

  /** Loads label tiles and adds them to the map */
  function addLabelOverlay() {

    map.createPane('labelPane');
    map.getPane('labelPane').style.zIndex = 401;
    // future edit: all types of items to different panes, to facilitate stacking
    map.getPane('labelPane').style.pointerEvents = 'none';

    const referenceOverlayUrlBase = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Reference_Overlay/MapServer/tile/{z}/{y}/{x}';
    const referenceOverlayUrlSuffix = DETECT_RETINA ? (L.Browser.retina ? '@2x.png' : '.png') : '.png';
    const referenceOverlay = L.tileLayer(referenceOverlayUrlBase + referenceOverlayUrlSuffix, {
      attribution: 'Reference tiles &copy; Esri &mdash; Source: USGS, Esri, TANA, DeLorme, and NPS',
      ext: 'png',
      pane: 'labelPane',
      opacity: 0.5,
    });
    referenceOverlay.addTo(map);

    // also create a pane for overlays that need to go on top of labels
    // fmi https://leafletjs.com/reference.html#map-pane
    map.createPane('topTilePane');
    map.getPane('topTilePane').style.zIndex = 402;
    map.createPane('topOverlayPane');
    map.getPane('topOverlayPane').style.zIndex = 403;
  }

  function initMap(options, chapters, galleries, birds) {

    createDocumentSettings(options);

    document.title = getSetting('_mapTitle');
    $('#header').append('<h1>' + (getSetting('_mapTitle') || '') + '</h1>');
    $('#header').append('<p class="map-subtitle">' + (getSetting('_mapSubtitle') || '') + '</p>');

    // Add logo
    if (getSetting('_mapLogo')) {
      $('#logo').append('<img src="' + getSetting('_mapLogo') + '" />');
    } else {
      $('#logo').css('display', 'none');
    }

    // Load tiles
    addBaseMap();
    addLabelOverlay();

    // add empty LayerGroup to contain any geojson overlays
    const jsonLayers = L.layerGroup([]);
    jsonLayers.addTo(map);

    // Add scale
    L.control.scale({
      position: 'topright',
      maxWidth: 200,
      imperial: true,
      metric: false,
    }).addTo(map);

    // Add zoom controls
    L.control.zoom({
      position: 'topright',
    }).addTo(map);

    // Map is full opacity when clicked
    $('#map').click(function(){
      $('#map').css('opacity', 1.0);
    });

    const markers = [];

    const markActiveColor = function(k) {
      for (let j = 0; j < markers.length; j++) {
        if (markers[j] && markers[j]._icon) {

          /* Removes marker-active class from all markers */
          markers[j]._icon.className = markers[j]._icon.className.replace(' marker-active', '');

          /* Adds marker-active class, which is orange, to marker k */
          if (j === k) {
            markers[k]._icon.className += ' marker-active';
          }
        }
      }
    }

    let numberedMarkerCount = 0;

    let currentlyInFocus; // integer to specify each chapter is currently in focus
    let overlay;  // URL of the overlay for in-focus chapter
    let jsonGeneration = 0; // bumped whenever jsonLayers is cleared

    const headingList = [];

    // propagate chapters: if each chapter doesn't have a heading, use the last non-null heading
    for (let i = 0; i < chapters.length; i++) {
      let headingIndex = i;
      while ((!chapters[i]['Section']) && (headingIndex >= 0)) {
        chapters[i]['Section'] = chapters[headingIndex]['Chapter'];
        chapters[i]['SectionIndex'] = headingIndex;
        headingIndex += -1;
      }
    }

    // get galleries accessor, e.g. g['clinton'] for clinton gallery
    const g = groupArrayOfObjects(galleries, "Gallery");

    // get bird taxon accessor, e.g. b['norsho'][0] for northern shoveler
    const b = groupArrayOfObjects(birds, "Taxon ID");

    // map of file extensions to the HTML element used to display them
    const mediaTypes = {
      'jpg': 'img',
      'jpeg': 'img',
      'png': 'img',
      'tiff': 'img',
      'gif': 'img',
      'mp3': 'audio',
      'ogg': 'audio',
      'wav': 'audio',
      'mp4': 'video',
    };

    const enableLightbox = getSetting('_enableLightbox') === 'yes';

    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i];

      if ( !isNaN(parseFloat(c['Latitude'])) && !isNaN(parseFloat(c['Longitude']))) {
        const lat = parseFloat(c['Latitude']);
        const lon = parseFloat(c['Longitude']);

        if (c['Marker'] === 'Numbered') {
          numberedMarkerCount += 1;
        }

        const markerNumber = numberedMarkerCount;

        const marker = L.marker([lat, lon], {
          icon: L.divIcon({
            className: c['Marker'] === 'Numbered' ? "leaflet-marker-icon-div-numbered" : "leaflet-marker-icon-div-plain",
            iconSize:     [36, 36], // size of the icon
            iconAnchor:   [18, 33], // point of the icon which will correspond to marker's location
            html: c['Marker'] === 'Numbered' ? '<p>' + markerNumber + '</p>' : null,
            }),
          opacity: c['Marker'] === 'Hidden' ? 0 : 0.75,
          interactive: c['Marker'] === 'Hidden' ? false : true,
        });

        markers.push(marker);

      } else {
        markers.push(null);
      }

      // Add chapter container
      const container = $('<div></div>', {
        id: 'container' + i,
        class: 'chapter-container'
      });

      // Add media and credits: YouTube, audio, or image
      let media = null;
      let mediaContainer = null;

      // Add media source
      let source = '';
      if (c['Media Credit']) {
        source = $('<span>', {
          class: 'source'
        }).append(c['Media Credit'])
      }

      // YouTube or Google Drive video embed
      if (c['Media Link']
      && (c['Media Link'].indexOf('youtube.com/') > -1 || c['Media Link'].indexOf('drive.google.com/file/') > -1)
      ) {
        media = $('<iframe></iframe>', {
          src: c['Media Link'],
          width: '100%',
          height: '100%',
          frameborder: '0',
          allow: 'autoplay; encrypted-media',
          allowfullscreen: 'allowfullscreen',
        });

        mediaContainer = $('<div></div>', {
          class: 'img-container'
        }).append(media).after(source);
      }

      // Gallery
      if (c['Media Link'] && c['Media Link'].substring(0, 8) == 'gallery:') {
        mediaContainer = $('<div></div>', {
          class: 'gallery-container'
        });

        const galleryId = c['Media Link'].substring(8,);
        const galleryItems = g[galleryId] || [];

        for (let item = 0; item < galleryItems.length; item++) {
          const galleryItem = galleryItems[item];
          media = $('<img>', {
            'src': galleryItem['Image'],
            'loading': 'lazy',
            'alt': galleryItem['Caption'],
            'class': i == 0 ? 'gallery-first-item' : 'gallery-other-item',
          });

          if (enableLightbox) {
            const lightboxWrapper = $('<a></a>', {
              'data-lightbox': galleryId,
              'href': galleryItem['Image'],
              'data-alt': galleryItem['Caption'],
              'data-title': galleryItem['Caption'],
            });
            media = lightboxWrapper.append(media);
          }

          mediaContainer.append(media);
        }

        mediaContainer.after(source);
      }


      // If not YouTube or a gallery: either audio, video or image

      const mediaExt = c['Media Link'] ? c['Media Link'].split('.').pop().toLowerCase() : '';
      const mediaType = mediaTypes[mediaExt];

      if (mediaType) {
        if (mediaType == 'img') {
          media = $('<img>', {
            'class': 'image',
            'src': c['Media Link'],
            'loading': 'lazy',
            'alt': c['Media Credit'],
            })
          const lightboxWrapper = $('<a></a>', {
            'data-lightbox': c['Media Link'],
            'href': c['Media Link'],
            'data-title': c['Media Credit'],
            'data-alt': c['Media Credit'],
          });
          media = lightboxWrapper.append(media);
        } else {
          media = $('<' + mediaType + '>', {
            src: c['Media Link'],
            controls: mediaType != 'img' ? 'controls' : '',
            autoplay: mediaType === 'video' ? 'autoplay' : '',
            muted: mediaType === 'video' ? 'muted' : '',
            alt: c['Chapter']
          });
        }
        mediaContainer = $('<div>', {
          class: mediaType + '-container'
        }).append(media).after(source);
      }

      if (c['Chapter']) {
        container.append('<h2 class="chapter-header">' + c['Chapter'] + '</h2>');
        headingList.push({'index': i, 'name': c['Chapter']});
      }
      if (c['Subchapter']) {
        container.append('<h3 class="chapter-subheader">' + c['Subchapter'] + '</h3>');
      }
      container
        .append(media ? mediaContainer : '')
        .append(media ? source : '')
        .append($('<div class="description-wrapper">')
          .append('<div class="description-main">' + c['Description'] + '</div>')
          .append(c['Description 2'] ? '<div class="description-detail">' + c['Description 2'] + '</div>' : '')
        );

      $('#contents').append(container);

    }

    changeAttribution();

    /* Change image container heights */
    const imgContainerHeight = parseInt(trySetting('_imgContainerHeight','0'), 10);
    if (imgContainerHeight > 0) {
      $('.img-container').css({
        'height': imgContainerHeight + 'px',
        'max-height': imgContainerHeight + 'px',
      });
    }

    let currentSection = '';

    // Parse a "key: value; key: value" string into an object
    function parseFeatureProperties(str) {
      const props = {};
      if (!str) { return props; }
      const pairs = str.split(';');
      for (let p = 0; p < pairs.length; p++) {
        const parts = pairs[p].split(':');
        if (parts.length === 2) {
          props[parts[0].trim()] = parts[1].trim();
        }
      }
      return props;
    }

    // Fetch a GeoJSON file and add it to jsonLayers, styled by feature properties
    // falling back to the chapter's property string. Responses that arrive after
    // the layers have been cleared for a newer chapter are discarded.
    function loadGeoJsonOverlay(url, propsString, chapter, zoomTo) {
      if (!url) { return; }
      const generation = jsonGeneration;
      $.getJSON(url, function(geojson) {
        if (generation !== jsonGeneration) { return; }
        const props = parseFeatureProperties(propsString);
        const layer = L.geoJson(geojson, {
          pane: chapter['Top Level Overlay'] ? 'topOverlayPane' : 'overlayPane',
          style: function(feature) {
            const fp = feature.properties || {};
            return {
              stroke: fp.stroke !== undefined ? fp.stroke : (props.stroke !== undefined ? props.stroke : true),
              color: fp.color || props.color || '#ff0000',
              weight: fp.weight || props.weight || 1,
              opacity: fp.opacity || props.opacity || 0.5,
              lineCap: fp.lineCap || props.lineCap || 'round',
              lineJoin: fp.lineJoin || props.lineJoin || 'round',
              dashArray: fp.dashArray || props.dashArray || '',
              dashOffset: fp.dashOffset || props.dashOffset || '',
              fill: fp.fill || props.fill || false,
              fillColor: fp.fillColor || props.fillColor || '#ffffff',
              fillOpacity: fp.fillOpacity || props.fillOpacity || 0.5,
              fillRule: fp.fillRule || props.fillRule || 'evenodd',
            };
          }
        });
        layer.addTo(jsonLayers);

        if (zoomTo && layer.getBounds().isValid()) {
          map.flyToBounds(layer.getBounds(), {
            maxZoom: MAX_ZOOM,
            animate: true,
            duration: 0.75, // default is 2 seconds
          });
        }
      }).fail(function(jqxhr, status, err) {
        console.error('GeoJSON load failed: ' + url, status, err);
      });
    }


    // ---- Scroll position <-> chapter ----
    // Chapter positions are measured from the live layout (and re-measured
    // whenever anything in the narration changes size), rather than computed
    // once at load, so they stay exact as fonts, images and the nav bar settle.
    // URL hashes are 1-based chapter numbers: #1 is the first chapter.

    const contentsEl = document.getElementById('contents');
    const navEl = document.getElementById('nav');
    const headerEl = document.getElementById('header');
    const $contents = $(contentsEl);
    const $chapterContainers = $('.chapter-container');
    const chapterEls = $chapterContainers.toArray();

    // a chapter becomes active once its top is within this many pixels of the
    // top of the visible reading area (just below the pinned nav bar)
    const ACTIVATION_OFFSET = 70;

    let chapterTops = null; // cached offsets of each chapter within the scroll content

    // When anything in the narration changes size (fonts or images loading, the
    // nav bar wrapping, window resize/rotation), forget the cached positions and,
    // if we are parked on a chapter from a jump, re-align it to the top.
    function onLayoutChange() {
      chapterTops = null;
      if (jump) { alignToChapter(jump.chapter); }
    }
    if (window.ResizeObserver) {
      const resizeObserver = new ResizeObserver(onLayoutChange);
      chapterEls.concat([headerEl, navEl]).forEach(function(el) { resizeObserver.observe(el); });
    }
    $(window).on('resize', onLayoutChange);

    function getChapterTops() {
      if (!chapterTops || !window.ResizeObserver) {
        const base = contentsEl.getBoundingClientRect().top - contentsEl.scrollTop;
        chapterTops = chapterEls.map(function(el) { return el.getBoundingClientRect().top - base; });
      }
      return chapterTops;
    }

    // height of the nav bar when it is pinned over the reading area (0 on mobile, where it scrolls away)
    function pinnedNavHeight() {
      return window.getComputedStyle(navEl).position === 'sticky' ? navEl.offsetHeight : 0;
    }

    // the chapter whose block is at the top of the reading area for a scroll position
    function chapterAtPosition(position) {
      const tops = getChapterTops();
      const line = position + pinnedNavHeight() + ACTIVATION_OFFSET;
      let active = 0;
      for (let i = 1; i < tops.length && tops[i] <= line; i++) {
        active = i;
      }
      return active;
    }

    // A programmatic jump. While set (i.e. until the user scrolls by hand), the
    // requested chapter stays active even if it is shorter than ACTIVATION_OFFSET,
    // and stays aligned to the top if the layout above it changes.
    let jump = null;

    // set the scroll position so the top of chapter i sits exactly at the top of the reading area
    function alignToChapter(i) {
      contentsEl.scrollTop = Math.max(0, getChapterTops()[i] - pinnedNavHeight());
      jump = {chapter: i, position: contentsEl.scrollTop}; // read back: the browser may clamp it
    }

    function scrollToChapter(i) {
      alignToChapter(Math.max(0, Math.min(chapterEls.length - 1, i)));
      updateMap(false);
    }

    function scrollToTop() {
      jump = null;
      contentsEl.scrollTop = 0;
      updateMap(false);
    }

    let scrolledPastHeader = null; // whether the header has scrolled out of view

    // Execute whenever the narration scrolls, or on initial load
    // (wrapped so jQuery's event object isn't passed in as `initial`)
    $contents.scroll(function() { updateMap(false); });

    // Any scrolling input from the user ends a jump. (Detected from input events
    // rather than scroll position, because browsers also shift the scroll position
    // themselves when content above changes size.) mousedown covers dragging the
    // scrollbar; a click on a nav link starts a new jump right after it.
    $contents.on('wheel touchstart mousedown', function() { jump = null; });
    $(document).on('keydown', function() { jump = null; });

    function updateMap(initial = false) {
      const currentPosition = contentsEl.scrollTop;

      // Show the back-to-top button (mobile) once the header has scrolled away.
      // (Pinning the nav bar is handled in CSS with position: sticky.)
      const pastHeader = currentPosition >= headerEl.offsetHeight + navEl.offsetHeight;
      if (pastHeader !== scrolledPastHeader) {
        scrolledPastHeader = pastHeader;
        $('#back-to-top').css('visibility', pastHeader ? 'visible' : 'hidden');
      }

      // also end the jump if the view has moved well away from it without user
      // input on the page (e.g. stepping through find-in-page matches)
      if (jump && Math.abs(currentPosition - jump.position) > contentsEl.clientHeight / 2) {
        jump = null;
      }
      const i = jump ? jump.chapter : chapterAtPosition(currentPosition);

      // nothing more to do unless we have scrolled to a new chapter
      if (i === currentlyInFocus && !initial) { return; }

      // Update URL hash without adding a history entry for every chapter scrolled past
      history.replaceState(null, '', '#' + (i + 1));

      // Remove styling for the old in-focus chapter and
      // add it to the new active chapter
      $chapterContainers.removeClass("in-focus").addClass("out-focus");
      $chapterContainers.eq(i).addClass("in-focus").removeClass("out-focus");

      currentlyInFocus = i;
      markActiveColor(currentlyInFocus);

      const c = chapters[i];

      // if the section heading has changed
      if (c['Section'] != currentSection) {
        currentSection = c['Section'];
        document.title = getSetting('_mapTitle') + ': ' + c['Section'];
        /* style the nav buttons */
        $('[id^=nav-heading-item-]:not(#nav-heading-item-'+ c['SectionIndex'] + ')').removeClass('nav-heading-item-selected');
        $('#nav-heading-item-'+ c['SectionIndex']).addClass('nav-heading-item-selected');
        /* show only the marker pins in this section */
        for (let j = 0; j < markers.length; j++) {
          if (markers[j] && markers[j]._icon) {
            markers[j]._icon.className = markers[j]._icon.className.replace('marker-section-active', 'marker-section-inactive');
            if (markers[j]['Section'] == c['Section']) {
              markers[j]._icon.className = markers[j]._icon.className.replace('marker-section-inactive', 'marker-section-active');
            }
          }
        }
      }

      // Fly to the new marker destination if latitude and longitude exist
      if (c['Latitude'] && c['Longitude']) {
        const zoom = c['Zoom'] ? parseInt(c['Zoom'], 10) : Math.round(map.getZoom());
        map.flyTo([c['Latitude'], c['Longitude']], zoom, {
          animate: true,
          duration: 0.75, // default is 2 seconds
        });
      }

      $('#non-map-content').hide();
      // show the correct non-map content if provided
      if (c['Non-Map Content']) {
        $('#non-map-content-inner').remove();
        $('#non-map-content').append('<div id="non-map-content-inner">' + c['Non-Map Content'] + '</div>');
        $('#non-map-content').show();
      }

      // Remove GeoJson overlay layer(s) existing (unless there is no marker)
      if (c['Longitude']) {
        jsonLayers.clearLayers();
        jsonGeneration += 1; // invalidates any GeoJSON requests still in flight
      }

      // Fade out the map if there is no marker
      if (c['Longitude']) {
        $('#map').css('opacity', 1.0);
      } else {
        $('#map').css('opacity', 0.33);
      }

      // Load GeoJSON overlay(s); zoom to the first one if 'Zoom to GeoJSON' is set
      loadGeoJsonOverlay(c['GeoJSON Overlay'], c['GeoJSON Feature Properties'], c, !!c['Zoom to GeoJSON']);
      loadGeoJsonOverlay(c['GeoJSON Overlay 2'], c['GeoJSON Feature Properties 2'], c, false);

      // Add chapter's overlay tiles if specified in options
      if (c['Tile Overlay']) {

        const maxNativeZoomLevel = c['Max Native Zoom'] ? parseInt(c['Max Native Zoom'], 10) : MAX_ZOOM;
        const overlayParams = {
          pane: c['Top Level Overlay'] ? 'topTilePane' : 'tilePane', // need to fix: pane not correctly adding
          detectRetina: DETECT_RETINA,
          maxNativeZoom: DETECT_RETINA ? (L.Browser.retina ? (maxNativeZoomLevel - 1) : maxNativeZoomLevel) : maxNativeZoomLevel,
        }

        // replace the overlay only if the tile URL template changed
        if (!map.hasLayer(overlay) || overlay._url !== c['Tile Overlay']) {
          if (overlay && map.hasLayer(overlay)) { map.removeLayer(overlay); }
          overlay = L.tileLayer(c['Tile Overlay'], overlayParams);
          overlay.addTo(map);
        }

        overlay.setOpacity(c['Tile Overlay Opacity'] ? c['Tile Overlay Opacity'] : 1);

      } else {
        // remove the overlay layer if it's not needed (keep it if the next slide is faded out)
        if (map.hasLayer(overlay)) {
          if (c['Longitude']) {
            map.removeLayer(overlay);
          }
        }
      }

      // show the correct legend overlay if provided
      if (c['Overlay Legend']) {
        $('#legend-image').attr('src', c['Overlay Legend']);
        $('#legend').show();
      } else {
        $('#legend').hide();
      }

      // Update layer credits
      const creditHtml =  c['Map Credit'] ? '<strong>' + c['Map Credit'] + '</strong> | ' : '';
      $('#layer-credit-wrapper').html(creditHtml);

      // and close the lightbox if it's open
      closeLightbox();
    }

    // Back/forward buttons or an edited URL: go to the chapter in the hash
    $(window).on('hashchange', function() {
      const n = parseInt(location.hash.slice(1), 10);
      if (n >= 1) { scrollToChapter(n - 1); }
    });

    /* back to top button at the bottom */
    $('#contents').append(" \
      <div id='space-at-the-bottom'> \
        <a href='#1'>  \
          <svg class='icon-chevron-up' viewBox='0 0 448 512' aria-hidden='true'><path d='M240.971 130.524l194.343 194.343c9.373 9.373 9.373 24.569 0 33.941l-22.667 22.667c-9.357 9.357-24.522 9.375-33.901.04L224 227.495 69.255 381.516c-9.379 9.335-24.544 9.317-33.901-.04l-22.667-22.667c-9.373-9.373-9.373-24.569 0-33.941L207.03 130.525c9.372-9.373 24.568-9.373 33.941-.001z'/></svg><br> \
          <small>Top</small>  \
        </a> \
      </div> \
    ");
    $('#space-at-the-bottom a').click(function(e) {
      e.preventDefault();
      scrollToTop();
    });


    let endPixels = parseInt(getSetting('_pixelsAfterFinalChapter') || '0', 10);
    if (endPixels > 100) {
      $('#space-at-the-bottom').css({
        'height': (endPixels / 2) + 'px',
        'padding-top': (endPixels / 2) + 'px',
      });
    }

    const bounds = [];
    for (let i = 0; i < markers.length; i++) {
      if (markers[i]) {
        markers[i].addTo(map);
        markers[i].on('click', function() {
          scrollToChapter(i);
        });
        bounds.push(markers[i].getLatLng());

        markers[i]['Section'] = chapters[i]['Section'];
        if (markers[i]._icon) {
          markers[i]._icon.className += ' marker-section-inactive';
        }
      }
    }
    if (bounds.length > 0) {
      map.fitBounds(bounds);
    }

    $('#map, #narration, #title').css('visibility', 'visible');
    $('div.loader').css('visibility', 'hidden');

    $('div#container0').addClass("in-focus");

    // Create navigation bar
    const navBar = $('<ol>', {
      id: 'nav-bar',
    });

    // Create heading navigation bar
    for (let i = 0; i < headingList.length; i++) {
      headingList[i]['button'] = $('<a>', {
          href: '#' + (headingList[i]['index'] + 1),
        }).append(headingList[i]['name']);
      headingList[i]['wrapper'] = $('<li>', {
          class: 'nav-heading-item',
          id: 'nav-heading-item-' + headingList[i]['index'],
        }).append(headingList[i]['button']);
      navBar.append(headingList[i]['wrapper']);
    }
    $('div#nav').append(navBar);
    // fix the height in place
    $('div#nav').css({'height': $('#nav-bar').outerHeight()});

    // Create back-to-top link for mobile
    $('div#back-to-top').click(scrollToTop);

    // Navigation bar links jump to the top of their chapter
    for (let i = 0; i < headingList.length; i++) {
      const chapterIndex = headingList[i]['index'];
      headingList[i]['button'].click(function(e) {
        e.preventDefault();
        scrollToChapter(chapterIndex);
      });
    }

    // Create tooltips for birds
    $('.taxon').each(function() {
      const taxon = $(this).attr('data-taxon');
      const tooltipTitle = b[taxon] ? b[taxon][0]['Common Name'] : '';
      const tooltipSubtitle = b[taxon] ? b[taxon][0]['Scientific Name'] : '';
      const tooltipImageId = b[taxon] ? b[taxon][0]['Plate'] : '';
      const tooltipImage = $('<img>', {
        class: 'tooltip-image',
        src: 'media/boa_plates_web/' + tooltipImageId + '.jpg',
        loading: 'lazy', // tooltips are hidden until hovered; don't fetch all plates up front
      });
      const tooltipLinks = $('<ul>')
        .append($('<li>').append('<a href="https://www.allaboutbirds.org/guide/' + taxon + '" target=_blank>Bird Guide</a>'))
        .append($('<li>').append('<a href="https://ebird.org/barchart?r=US-CA_239&spp=' + taxon + '" target=_blank>Seasonal Frequency</a>'))
        .append($('<li>').append('<a href="https://ebird.org/science/status-and-trends/' + taxon + '/abundance-map?static=true" target=_blank>Range & Abundance Maps</a>'))
        .append($('<li>').append('<a href="https://search.macaulaylibrary.org/catalog?regionCode=L443535&taxonCode=' + taxon + '" target=_blank>Photo Library</a>'));
      const tooltip = $('<div>', {
        class: 'tooltip',
      })
      .append('<p class=tooltip-title>' + tooltipTitle + '</p>')
      .append('<p class=tooltip-subtitle>' + tooltipSubtitle + '</p>')
      .append(tooltipLinks)
      .append(tooltipImage);
      $(this).append(tooltip);
      // Re-place an open tooltip once its plate image arrives and its height is known
      tooltipImage.on('load', function() {
        if (tooltip.parent().hasClass('tooltip-open')) { placeTooltip(tooltip); }
      });
    });

    // Bird tooltips open on hover with a mouse; on touch screens a tap toggles them.
    // Tapping elsewhere closes them. Mouse clicks are ignored so desktop behavior is unchanged.
    function placeTooltip(tooltip) {
      tooltip.removeClass('tooltip-above');
      const panel = contentsEl.getBoundingClientRect();
      const word = tooltip.parent()[0].getBoundingClientRect();
      const height = tooltip.outerHeight();
      const spaceBelow = panel.bottom - word.bottom;
      const spaceAbove = word.top - Math.max(panel.top, navEl.getBoundingClientRect().bottom);
      if (height > spaceBelow && spaceAbove > spaceBelow) {
        tooltip.addClass('tooltip-above');
      }
      // Still doesn't fit (short phone panel): scroll just enough to bring it all into view
      const box = tooltip[0].getBoundingClientRect();
      const visibleTop = Math.max(panel.top, navEl.getBoundingClientRect().bottom);
      if (box.bottom > panel.bottom) {
        contentsEl.scrollBy({top: Math.min(box.bottom - panel.bottom + 8, box.top - visibleTop), behavior: 'smooth'});
      } else if (box.top < visibleTop) {
        contentsEl.scrollBy({top: box.top - visibleTop - 8, behavior: 'smooth'});
      }
    }
    function closeTooltips(except) {
      $('.taxon.tooltip-open').not(except).removeClass('tooltip-open');
    }
    let lastPointerType = 'mouse';
    $(document).on('pointerdown', function(e) {
      lastPointerType = e.originalEvent.pointerType || 'mouse';
      if (!$(e.target).closest('.taxon').length) { closeTooltips(); }
    });
    $('.taxon').on('click', function(e) {
      if (lastPointerType === 'mouse' || $(e.target).closest('.tooltip a').length) { return; }
      const taxon = $(this);
      closeTooltips(taxon);
      taxon.toggleClass('tooltip-open');
      if (taxon.hasClass('tooltip-open')) { placeTooltip(taxon.children('.tooltip')); }
    });

    // On first load, go to the chapter in the hash (e.g. #41), else start at the top
    const parsedHash = parseInt(location.hash.slice(1) || '0', 10);
    if (parsedHash > 1) {
      scrollToChapter(parsedHash - 1);
    } else {
      updateMap(true);
    }


  }

  /**
   * Changes map attribution text in bottom-right
   */
  function changeAttribution() {
    const attributionHTML = $('.leaflet-control-attribution')[0].innerHTML;
    const credit = trySetting('_attributionText', '');
    const layerCreditWrapper = $('<div>', {
      id: 'layer-credit-wrapper',
    });
    $('.leaflet-control-attribution')[0].innerHTML = credit + ' | Built with ' + attributionHTML;
    $('.leaflet-control-attribution').prepend(layerCreditWrapper);
  }

  // closes the lightbox
  function closeLightbox() {
    const overlay = document.getElementById('lightboxOverlay');
    const lb = document.getElementById('lightbox');
    if (overlay) overlay.style.display = "none";
    if (lb) lb.style.display = "none";
  }

  function groupArrayOfObjects(list, key) {
   // https://www.codegrepper.com/code-examples/javascript/how+to+group+similar+data+in+javascript
  return list.reduce(function(rv, x) {
    (rv[x[key]] = rv[x[key]] || []).push(x);
    return rv;
  }, {});
  }

});

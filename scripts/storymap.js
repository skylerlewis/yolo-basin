$(window).on('load', function() {

  var documentSettings = {};

  // Some constants, such as default settings
  const MAX_ZOOM = 16;

  // Get preferences from query string
  const queryString = window.location.search;
  const urlParams = new URLSearchParams(queryString);

  // Force retina display with ?retina= or ?retina=true
  const DETECT_RETINA = urlParams.get('retina') === 'true' || urlParams.has('retina');

  // Get CSV inputs and use to execute initMap function
  $.get('csv/Options.csv', function(options) {
    $.get('csv/Chapters.csv', function(chapters) {
      $.get('csv/Galleries.csv', function(galleries) {
        $.get('csv/Birds.csv', function(birds) {
          initMap(
            $.csv.toObjects(options),
            $.csv.toObjects(chapters),
            $.csv.toObjects(galleries),
            $.csv.toObjects(birds)
          );
        })
      })
    })
  })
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

    const chapterContainerMargin = 20; // this needs to match .chapter-container top+bottom margin in CSS

    let paused = false;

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

    const pixelsAbove = [];
    let chapterCount = 0;
    let numberedMarkerCount = 0;

    let currentlyInFocus; // integer to specify each chapter is currently in focus
    let overlay;  // URL of the overlay for in-focus chapter
    let geoJsonOverlay = null;
    let geoJsonOverlay2 = null;

    const headingList = [];
    const subheadingList = [];

    // propagate chapters: if each chapter doesn't have a heading, use the last non-null heading
    for (let i = 0; i < chapters.length; i++) {
      let headingIndex = parseInt(i, 10);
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

    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i];
      const cPrev = chapters[i-1];
      const cNext = chapters[i+1];

      if ( !isNaN(parseFloat(c['Latitude'])) && !isNaN(parseFloat(c['Longitude']))) {
        const lat = parseFloat(c['Latitude']);
        const lon = parseFloat(c['Longitude']);

        chapterCount += 1;

        if (c['Marker'] === 'Numbered') {
          numberedMarkerCount += 1;
        }

        // Use the second value (numberedMarkerCount) per your instruction:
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

          const enableLightbox = getSetting('_enableLightbox') === 'yes' ? true : false;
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


      // If not YouTube: either audio or image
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
      }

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
      };
      if (c['Subchapter']) {
        container.append('<h3 class="chapter-subheader">' + c['Subchapter'] + '</h3>');
        // Note: original code referenced headingIndex here which may be undefined; preserve behavior by using c.SectionIndex if present
        subheadingList.push({'index': i, 'sectionIndex': c['SectionIndex'] || 0 ,'name': c['Chapter']});
      };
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
    
    const scrollThreshold = 120; //80;

    // For each block (chapter), calculate how many pixels above it
    const titleHeight = $('div#title').outerHeight(true);
    const headerHeight = $('div#header').outerHeight(true);
    const navHeight = $('div#nav').outerHeight(true);
    pixelsAbove[0] = headerHeight + navHeight - scrollThreshold; // this controls how far down you have to scroll to trigger the next chapter
    for (let i = 1; i < chapters.length; i++) {
      pixelsAbove[i] = $('#container' + i).offset().top - titleHeight - navHeight - 200;  
      // change at 100 pixels from top of scroll area
    }
    pixelsAbove.push(Number.MAX_VALUE);

    let currentSection = '';

    // Execute whenever the map scrolls, or on initial load
    $('div#contents').scroll(updateMap);

    function updateMap(initial = false) {
      const currentPosition = $('div#contents').scrollTop();

      // Make navbar fix to top on scroll
      if (currentPosition >= titleHeight + headerHeight) {
        $('#nav-bar').css('position', 'absolute').css('top',titleHeight);
        $('#back-to-top').css('visibility', 'visible');
      }
      if (currentPosition < titleHeight + headerHeight) {
        $('#nav-bar').css('position', 'static');
        $('#back-to-top').css('visibility', 'hidden');
      }
      
      // define what happens when we scroll
      for (let i = 0; i < pixelsAbove.length - 1; i++) {
        
        // execute the following if we have scrolled to a new section
        if ( (currentPosition >= pixelsAbove[i]
          && currentPosition < (pixelsAbove[i+1] - 2 * chapterContainerMargin)
          && currentlyInFocus != i) || initial
        ) {

          // Update URL hash
          location.hash = i + 1;

          // Remove styling for the old in-focus chapter and
          // add it to the new active chapter
          $('.chapter-container').removeClass("in-focus").addClass("out-focus");
          $('div#container' + i).addClass("in-focus").removeClass("out-focus");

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

          const currentCenter = map.getCenter();
          const currentLat = currentCenter ? roundFloat(currentCenter.lat, 5) : null;
          const currentLon = currentCenter ? roundFloat(currentCenter.lng, 5) : null;
          const currentZoom = Math.round(map.getZoom());
          const newLat = parseFloat(c['Latitude']) ? roundFloat(parseFloat(c['Latitude']), 5) : null;
          const newLon = parseFloat(c['Longitude']) ? roundFloat(parseFloat(c['Longitude']), 5) : null;
          const newZoom = parseInt(c['Zoom'] ? c['Zoom'] : currentZoom, 10);
          
          // Fly to the new marker destination if latitude and longitude exist
          if ((c['Latitude'] && c['Longitude'])
          ) { 
            const zoom = c['Zoom'] ? parseInt(c['Zoom'], 10) : currentZoom;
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
            // reset references
            geoJsonOverlay = null;
            geoJsonOverlay2 = null;
          }

          // Fade out the map if there is no marker
          if (c['Longitude']) {
            $('#map').css('opacity', 1.0);
          } else {
            $('#map').css('opacity', 0.33);
          }

          if (c['GeoJSON Overlay']) {
            // capture chapter c in this block
            (function(chapter) {
              $.getJSON(chapter['GeoJSON Overlay'], function(geojson) {

                // Parse properties string into a JS object
                let props = {};

                if (chapter['GeoJSON Feature Properties']) {
                  const propsArray = chapter['GeoJSON Feature Properties'].split(';');
                  props = {};
                  for (let p = 0; p < propsArray.length; p++) {
                    const parts = propsArray[p].split(':');
                    if (parts.length === 2) {
                      props[ parts[0].trim() ] = parts[1].trim();
                    }
                  }
                }

                geoJsonOverlay = L.geoJson(geojson, {
                  pane: chapter['Top Level Overlay'] ? 'topOverlayPane' : 'overlayPane',
                  style: function(feature) {
                    return {
                      stroke: feature.properties && feature.properties.stroke !== undefined ? feature.properties.stroke : (props.stroke !== undefined ? props.stroke : true),
                      color: (feature.properties && feature.properties.color) || props.color || '#ff0000',
                      weight: (feature.properties && feature.properties.weight) || props.weight || 1,
                      opacity: (feature.properties && feature.properties.opacity) || props.opacity || 0.5,
                      lineCap: (feature.properties && feature.properties.lineCap) || props.lineCap || 'round',
                      lineJoin: (feature.properties && feature.properties.lineJoin) || props.lineJoin || 'round',
                      dashArray: (feature.properties && feature.properties.dashArray) || props.dashArray || '',
                      dashOffset: (feature.properties && feature.properties.dashOffset) || props.dashOffset || '',
                      fill: (feature.properties && feature.properties.fill) || props.fill || false,
                      fillColor: (feature.properties && feature.properties.fillColor) || props.fillColor || '#ffffff',
                      fillOpacity: (feature.properties && feature.properties.fillOpacity) || props.fillOpacity || 0.5,
                      fillRule: (feature.properties && feature.properties.fillRule) || props.fillRule || 'evenodd',
                    }
                  }
                });

                geoJsonOverlay.addTo(jsonLayers);
              }).fail(function(err){ console.error('GeoJSON load failed', err); });
            })(c);
          }
          
          if (c['GeoJSON Overlay 2']) {
            (function(chapter) {
              $.getJSON(chapter['GeoJSON Overlay 2'], function(geojson) {

                let props = {};
                if (chapter['GeoJSON Feature Properties 2']) {
                  const propsArray = chapter['GeoJSON Feature Properties 2'].split(';');
                  for (let p = 0; p < propsArray.length; p++) {
                    const parts = propsArray[p].split(':');
                    if (parts.length === 2) {
                      props[ parts[0].trim() ] = parts[1].trim();
                    }
                  }
                }

                geoJsonOverlay2 = L.geoJson(geojson, {
                  pane: chapter['Top Level Overlay'] ? 'topOverlayPane' : 'overlayPane',
                  style: function(feature) {
                    return {
                      stroke: feature.properties && feature.properties.stroke !== undefined ? feature.properties.stroke : (props.stroke !== undefined ? props.stroke : true),
                      color: (feature.properties && feature.properties.color) || props.color || '#ff0000',
                      weight: (feature.properties && feature.properties.weight) || props.weight || 1,
                      opacity: (feature.properties && feature.properties.opacity) || props.opacity || 0.5,
                      lineCap: (feature.properties && feature.properties.lineCap) || props.lineCap || 'round',
                      lineJoin: (feature.properties && feature.properties.lineJoin) || props.lineJoin || 'round',
                      dashArray: (feature.properties && feature.properties.dashArray) || props.dashArray || '',
                      dashOffset: (feature.properties && feature.properties.dashOffset) || props.dashOffset || '',
                      fill: (feature.properties && feature.properties.fill) || props.fill || false,
                      fillColor: (feature.properties && feature.properties.fillColor) || props.fillColor || '#ffffff',
                      fillOpacity: (feature.properties && feature.properties.fillOpacity) || props.fillOpacity || 0.5,
                      fillRule: (feature.properties && feature.properties.fillRule) || props.fillRule || 'evenodd',
                    }
                  }
                });
                
                geoJsonOverlay2.addTo(jsonLayers);
              }).fail(function(err){ console.error('GeoJSON2 load failed', err); });
            })(c);
          }
        
          // Add chapter's overlay tiles if specified in options
          if (c['Tile Overlay']) {

            const maxNativeZoomLevel = c['Max Native Zoom'] ? parseInt(c['Max Native Zoom'], 10) : MAX_ZOOM;
            const overlayParams = {
              pane: c['Top Level Overlay'] ? 'topTilePane' : 'tilePane', // need to fix: pane not correctly adding
              detectRetina: DETECT_RETINA,
              maxNativeZoom: DETECT_RETINA ? (L.Browser.retina ? (maxNativeZoomLevel - 1) : maxNativeZoomLevel) : maxNativeZoomLevel,
            }

            if (map.hasLayer(overlay)) {
              // attempt to compare by URL where possible; fallback: remove and re-add
              let needReplace = true;
              try {
                const currentTileUrl = overlay.getTileUrl ? overlay.getTileUrl({x:0,y:0}) : null;
                const newTileUrl = c['Tile Overlay'].replace('{x}','0').replace('{y}','0').replace('{z}',Math.round(map.getZoom()).toString());
                if (currentTileUrl && newTileUrl && currentTileUrl !== newTileUrl) {
                  needReplace = true;
                } else if (currentTileUrl && newTileUrl && currentTileUrl === newTileUrl) {
                  needReplace = false;
                }
              } catch (err) {
                needReplace = true;
              }

              if (needReplace) {
                try { map.removeLayer(overlay); } catch (e) {}
                overlay = L.tileLayer(c['Tile Overlay'], overlayParams);
                overlay.addTo(map);
              } 
            } else {
              overlay = L.tileLayer(c['Tile Overlay'], overlayParams);
              overlay.addTo(map);
            };
            
            overlay.setOpacity(c['Tile Overlay Opacity'] ? c['Tile Overlay Opacity'] : 1);
            
          } else {
            // remove the overlay layer if it's not needed (keep it if the next slide is faded out)
            if (map.hasLayer(overlay)) {
              if (c['Longitude']) {
                try { map.removeLayer(overlay); } catch (e) {}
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

          // zoom to geojson if specified
          if ((c['Zoom to GeoJSON']) && geoJsonOverlay) { 
            try {
              map.flyToBounds(geoJsonOverlay.getBounds(), {
                maxZoom: MAX_ZOOM,
                animate: true,
                duration: 0.75, // default is 2 seconds
              });
            } catch (err) {
              console.warn('flyToBounds failed', err);
            }
          }

          // No need to iterate through the following chapters
          break;
        }
      }

    }

    /* back to top button at the bottom */
    $('#contents').append(" \
      <div id='space-at-the-bottom'> \
        <a href='#1'>  \
          <i class='fa fa-chevron-up'></i></br> \
          <small>Top</small>  \
        </a> \
      </div> \
    ");
    $('#space-at-the-bottom a').click(function() {
      $('#contents').animate({
        scrollTop: 0
      }, 0) 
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
        markers[i]['_pixelsAbove'] = pixelsAbove[i];
        markers[i].on('click', function() {
          const pixels = parseInt(this._pixelsAbove, 10) + 20;
          $('div#contents').animate({
            scrollTop: pixels + 'px'}, 0);
        });
        try {
          bounds.push(markers[i].getLatLng());
        } catch (e) {}

        markers[i]['Section'] = chapters[i]['Section'];
        if (markers[i]._icon) {
          markers[i]._icon.className = markers[i]._icon.className += ' marker-section-inactive';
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
          href: '#' + headingList[i]['index'],
        }).append(headingList[i]['name']);
      headingList[i]['wrapper'] = $('<li>', {
          class: 'nav-heading-item',
          id: 'nav-heading-item-' + + headingList[i]['index'],
        }).append(headingList[i]['button']);
      navBar.append(headingList[i]['wrapper']);
    }
    $('div#nav').append(navBar);
    // fix the height in place
    $('div#nav').css({'height': $('#nav-bar').outerHeight()});

    // Create back-to-top link for mobile
    $('div#back-to-top').click(function(){
      $('div#contents').animate({
        scrollTop: '0px'}, 0);
    });

    const titleHeight2 = $('div#title').outerHeight(true);
    const headerHeight2 = $('div#header').outerHeight(true);
    const navHeight2 = $('div#nav').outerHeight(true);
    
    // Update links in navigation bar
    for (let i = 0; i < headingList.length; i++) {
      headingList[i]['button'].data('position', $('#container' + headingList[i]['index']).offset().top);
      headingList[i]['button'].click(function() {
        const target = $(this).data('position') - titleHeight2 - navHeight2 - scrollThreshold; // - 120
        $('#contents').animate({
          scrollTop: target
        }, 0) // getDuration(target, '#contents', 0.5))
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
    });

    // On first load, check hash and if it contains an number > 1, scroll down, else update map from initial location
    const parsedHash = parseInt(location.hash.slice(1) || '0', 10);
    if ((!parsedHash) || parsedHash === 1) {
      updateMap(true);
    } else {
      const containerId = parsedHash - 1;
      if (containerId > 0) {
        const target = $('#container' + containerId).offset().top - titleHeight - navHeight - scrollThreshold;
        $('#contents').animate({
          scrollTop: target 
        }, 0) // getDuration(target, '#contents', 0.5));
      }
    } 

    // Add Google Analytics if the ID exists
    const ga = getSetting('_googleAnalytics');
    if ( ga && ga.length >= 10 ) {
      const gaScript = document.createElement('script');
      gaScript.setAttribute('src','https://www.googletagmanager.com/gtag/js?id=' + ga);
      document.head.appendChild(gaScript);

      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', ga);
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

  // calculates a duration for scrolling
  // rate e.g. 0.5 = 1000px/500ms
  // context e.g. window or '#content'
  function getDuration(target, context, rate) {
    const currentTop = $(context).scrollTop();
    const distance = Math.abs(currentTop - target);
    return distance * rate;
  }

   // Method for precise rounding of floats
  const roundFloat = function(num, places) {
   const p = Math.pow(10, places);
   const n = (num * p) * (1 + Number.EPSILON);
   return Math.round(n) / p;
 }

  function groupArrayOfObjects(list, key) {
   // https://www.codegrepper.com/code-examples/javascript/how+to+group+similar+data+in+javascript
  return list.reduce(function(rv, x) {
    (rv[x[key]] = rv[x[key]] || []).push(x);
    return rv;
  }, {});
};

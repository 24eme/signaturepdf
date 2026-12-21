let pages = [];
let pdfRenderTasks = [];
let pdffile = null
let deletedMetadata = [];
let isLocalPath = false;
let isDavPath = false;
let hasModifications = false;
let sizeOfText = 0;
let pdf = null;


const xmp_correspondence = {
    ":creatortool" : "Creator",
    ":producer" : "Producer",
    ":title" : "Title",
    ":creator" : "Author",
};

const xmp_correspondence_reversed = Object.fromEntries(
    Object.entries(xmp_correspondence).map(([key, value]) => [value, key])
);


function responsiveDisplay() {
    let menu = document.getElementById('sidebarTools');
    let menuOffcanvas = new bootstrap.Offcanvas(menu);

    if(is_mobile()) {
        menu.classList.remove('show');
        menuOffcanvas.hide();
    } else {
        menuOffcanvas.show();
    }
    menu.classList.remove('d-md-block');
    menu.classList.remove('d-none');
};

async function loadPDF(pdfBlob) {
    showLoading('Loading')

    const filename = pdfBlob.name;
    const url = URL.createObjectURL(pdfBlob);
    document.title = filename + ' - ' + document.title;
    document.querySelector('#text_document_name span').innerText = filename;

    pdffile = pdfBlob

    const loadingTask = pdfjsLib.getDocument(url);
    pdf = await loadingTask.promise;

    const metadata = await pdf.getMetadata()
    const attachments = await pdf.getAttachments();
    
    
    // overwrite meta values with values from XMP
    
    if (metadata.metadata) {
        
        Object.entries(metadata.metadata.getAll()).forEach(([key, value]) => {
            
            Object.keys(xmp_correspondence).forEach(key_xmp => {
                
                if (!key.endsWith(key_xmp)) {
                    return;
                }
                
                const key_meta = xmp_correspondence[key_xmp];
                let new_value;
                
                if (":creator" === key_xmp) {
                    new_value = value.join(", ");
                } else {
                    new_value = value;
                }
                
                metadata.info[key_meta] = new_value;
                
            });
            
        });
        
    }
    
    
    // prepare the form display
    
    resetMetadatas();

    for(fieldKey in defaultFields) {
        addMetadata(fieldKey, null, defaultFields[fieldKey]['type'], false);
    }

    for(metaKey in metadata.info) {
        if(metaKey == "Custom" || metaKey == "PDFFormatVersion" || metaKey.match(/^Is/) || metaKey == "Trapped" || metaKey == "Language" || metaKey == "EncryptFilterName") {
            continue;
        }
        addMetadata(metaKey, metadata.info[metaKey], "text", false);
    }

    for(metaKey in metadata.info.Custom) {
        if(metaKey == "sha256") {
            continue;
        }

        addMetadata(metaKey, metadata.info.Custom[metaKey], "text", false);
    }

    if (attachments) {
        Object.entries(attachments).forEach(([_key, value]) => {
            if (value.filename.startsWith('factur-x') === false) {
                return
            }
            const decodedAttachment = new TextDecoder().decode(value.content)
            const parser = new DOMParser();
            const xml = parser.parseFromString(decodedAttachment, "application/xml")
            const error = xml.querySelector('parseerror')
            if (error) {
                console.log(error)
                return
            }

            const walker = xml.createTreeWalker(xml.firstChild, NodeFilter.SHOW_TEXT)
            while(walker.nextNode()) {
                const node = walker.currentNode

                const treeKey = []
                treeKey.push(node.parentNode.localName)

                let root = node.parentNode
                while (! (root.parentNode instanceof XMLDocument)) {
                    root = root.parentNode
                    treeKey.push(root.localName) // nodeName si on veut le namespace
                }

                const newInput = addMetadata(treeKey.join(' « '), node.textContent.trim(), "text", false, true)
                newInput.dataset.fromAttachment = value.filename
                newInput.disabled = true
            }
        })
    }

    document.querySelector('#container-pages').innerHTML = null;
    document.querySelectorAll('.hiddenCanvasElement').forEach(function(item) {
        item.remove();
    });
    for(let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++ ) {
        pdf.getPage(pageNumber).then(function(page) {
            let pageIndex = (page.pageNumber - 1);
            pages[pageIndex] = page;
            pageRender(pageIndex);
        });
    }

    if(document.querySelector('.input-metadata input')) {
        document.querySelector('.input-metadata input').focus();
    } else {
        document.getElementById('input_metadata_key').focus();
    }

    let itemNumber = 0;
    let pdfHtml = "";
    let pdfText = "";
    for(let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++ ) {
        let page = await pdf.getPage(pageNumber);
        let textContent = await page.getTextContent();
        let previousItem = null;
        for(let item of textContent.items) {
            if(!item.str) {
                continue;
            }
            if(previousItem && Math.abs(item.transform[5] - previousItem.transform[5]) < (item.transform[3] / 2)) {
                pdfText += " ";
                pdfHtml += " ";
            } else if(previousItem) {
                pdfText += "\n";
                pdfHtml += "<br />";
            }

            pdfText += item.str;
            pdfHtml += "<span data-id='"+itemNumber+"'>"+item.str+"</span>";

            previousItem = item;
            itemNumber++;
        }
    }
    pdfText = pdfText.replace(/[ ]+/g, " ");
    document.querySelector('#tab-text #pdf_text').innerHTML = pdfHtml;
    document.querySelector('#tab-text #pdf_text_container').classList.toggle('d-none', !document.querySelector('#tab-text #pdf_text').innerText);
    document.querySelector('#tab-text #pdf_notext').classList.toggle('d-none', document.querySelector('#tab-text #pdf_text').innerText);

    const blobText = new Blob([pdfText])
    document.querySelector('#nav-link-text span.badge').innerText = (Math.round(blobText.size / 1024 * 100) / 100) + ' ko';
    endLoading();

    return loadingTask;
}

async function pageRender(pageIndex) {

  let page = pages[pageIndex];

  let viewport = page.getViewport({scale: 1});
  let sizeWidth = document.getElementById('container-pages').offsetWidth;
  let scaleWidth = sizeWidth / viewport.width;
  let viewportWidth = page.getViewport({scale: scaleWidth });

  document.documentElement.style.setProperty('--scale-factor', scaleWidth) // needed to scale the textLayer
                                                                           // to the canvas size (var used in style attribute)

  viewport = viewportWidth;

  const containerPagePDF = document.createElement('div')
  const canvasPDF = document.createElement('canvas')
  const wrapperPDF = document.createElement('div')
  const textPDF = document.createElement('div')

  document.getElementById('container-pages').appendChild(containerPagePDF)
  containerPagePDF.appendChild(wrapperPDF)
  wrapperPDF.appendChild(canvasPDF)
  wrapperPDF.appendChild(textPDF)

  const context = canvasPDF.getContext('2d')

  canvasPDF.height = viewport.height;
  canvasPDF.width = viewport.width;
  canvasPDF.classList.add('shadow-sm');

  containerPagePDF.classList.add('page')
  containerPagePDF.setAttribute('id', 'container-page-'+pageIndex)

  wrapperPDF.classList.add('canvasWrapper');
  wrapperPDF.style.position = 'relative'

  textPDF.classList.add('textLayer')

  if(pdfRenderTasks[pageIndex]) {
    pdfRenderTasks[pageIndex].cancel();
  }
  pdfRenderTasks[pageIndex] = await page.render({
    canvasContext: context,
    viewport: viewport,
  });


  pdfRenderTasks[pageIndex].promise.then(function () {
    return page.getTextContent()
  }).then(function (textContent) {
      const textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          viewport: viewport,
          container: textPDF,
      });

      textLayer.render()
  })
}


window.addEventListener('message', function(event) {
    if (event.data.action === 'addMetadata' && event.data.key) {
        if (!event.data.value) {
            event.data.value = '';
        }
        console.log('addMetadata via message: '+event.data.key+'='+event.data.value);
        input = document.getElementsByName(event.data.key)[0];
        if (input) {
            input.focus();
            if (event.data.value) {
                setTimeout('document.getElementsByName("'+event.data.key+'")[0].value = "'+event.data.value+'";', 500);
            }
        }else{
            addMetadata(event.data.key, event.data.value);
            setTimeout('document.getElementsByName("'+event.data.key+'")[0].focus();', 100);
        }
        setIsChanged(true);
    }
});

function updateMetadataInfos() {
    let nb = 0;
    document.querySelectorAll('.input-metadata input').forEach(function(item) {
        if(item.value) {
            nb++;
        }
    });
    document.querySelector('#nav-link-metadata span.badge span').innerText = nb;
}

function resetMetadatas() {
    const metadataContainer = document.getElementById('form-metadata-container')

    while (metadataContainer.firstChild) {
        metadataContainer.removeChild(metadataContainer.firstChild);
    }
}

function addMetadata(key, value, type, focus, forceCreation = false) {
    if (! forceCreation) {
        let input = document.querySelector('.input-metadata input[name="'+key+'"]');

        if(input && !input.value) {
            input.value = value;
        }
        if(input && focus) {
            input.focus();
        }
        if(input) {
            return input;
        }
    }

    let div = document.createElement('div');
    div.classList.add('form-floating', 'mt-3', 'input-metadata');

    input = document.createElement('input');
    input.value = value;
    input.type = type;
    input.name = key;
    input.classList.add('form-control');

    let label = document.createElement('label');
    label.innerText = key;

    let deleteButton = document.createElement('div')
    deleteButton.title = "Supprimer cette metadonnée"
    deleteButton.innerHTML = "×"
    deleteButton.classList.add('delete-metadata')

    div.appendChild(input);
    div.appendChild(label);
    div.appendChild(deleteButton);
    document.getElementById('form-metadata-container').appendChild(div);

    if(focus) {
        input.focus();
    }

    updateMetadataInfos();

    return input
}

function deleteMetadata(el) {
    if (confirm("Souhaitez-vous supprimer ce champ ?") === false) return;

    const input = el.closest('.input-metadata')
    const label = input.querySelector('label').innerText
    deletedMetadata.push(label)
    input.remove()
    updateMetadataInfos();
}

function setIsChanged(changed) {
    hasModifications = changed;
    document.getElementById('save_local').disabled = !changed;
    document.getElementById('save_mobile_local').disabled = !changed;
    document.getElementById('save_local').classList.toggle('btn-primary', changed);
    document.getElementById('save_local').classList.toggle('btn-outline-primary', !changed);
    document.getElementById('save_mobile_local').classList.toggle('btn-primary', changed);
    document.getElementById('save_mobile_local').classList.toggle('btn-outline-primary', !changed);
}

async function save() {
    const PDFDocument = window['PDFLib'].PDFDocument
    const PDFHexString = window['PDFLib'].PDFHexString
    const PDFName = window['PDFLib'].PDFName

    const pdf = await PDFDocument.load(await pdffile.arrayBuffer(), { ignoreEncryption: true, password: "", updateMetadata: false });

    deletedMetadata.forEach(function (el) {
        pdf.getInfoDict().delete(PDFName.of(el))
    });

    
    // set up of the XMP storage
    
    let xmp;
    const ref = pdf.catalog.get(PDFName.of("Metadata"));
    
    if (ref) {
        
        let xmlStr = new TextDecoder().decode(pdf.context.lookup(ref).contents);
        xmp = new DOMParser().parseFromString(xmlStr, "application/xml");
        
        deletedMetadata.forEach(label => {
            
            const key_xmp = xmp_correspondence_reversed[label];
            
            if (key_xmp) {
                
                const nodeIterator = document.createNodeIterator(
                    xmp, NodeFilter.SHOW_ELEMENT);
                
                while ((currentNode = nodeIterator.nextNode())) {
                    
                    if (!currentNode.tagName.toLowerCase().endsWith(key_xmp)) {
                        continue;
                    }
                    
                    currentNode.remove();
                    
                }
                
            }
            
        });
        
    }
    
    
    ([...document.getElementsByClassName('input-metadata')] || []).forEach(function (el) {
        const label = el.querySelector('label').innerText
        const input = el.querySelector('input').value
        
        if ('fromAttachment' in el.querySelector('input').dataset) {
            return;
        }
        
        if (xmp) {
            
            const key_xmp = xmp_correspondence_reversed[label];
            
            if (key_xmp) {
                
                const nodeIterator = document.createNodeIterator(
                    xmp, NodeFilter.SHOW_ELEMENT);
                
                while ((currentNode = nodeIterator.nextNode())) {
                    
                    if (!currentNode.tagName.toLowerCase().endsWith(key_xmp)) {
                        continue;
                    }
                    
                    if (":creator" === key_xmp) {
                        
                        const sequence = document.createElement("rdf:Seq");
                        
                        const auteur = document.createElement("rdf:li");
                        auteur.textContent = input;
                        
                        sequence.appendChild(auteur);
                        
                        currentNode.innerHTML = "";
                        currentNode.appendChild(sequence);
                        
                    } else {
                        currentNode.textContent = input;
                    }
                    
                }
                
            }
            
        }
        
        pdf.getInfoDict().set(PDFName.of(label), PDFHexString.fromText(input));
        
    });
    
    
    if (xmp) {
        
        let xmlStr = new XMLSerializer().serializeToString(xmp);
        
        pdf.context.assign(
            ref
            , pdf.context.stream(
                new TextEncoder().encode(xmlStr)
                , {Type: "Metadata", Subtype: "XML"}
            )
        );
        
    }
    

    const newPDF = new Blob([await pdf.save()], {type: "application/pdf"});

    if(window.location.hash && window.location.hash.match(/^\#local/)) {
        let apiUrl = window.location.origin + "/api/file/save?path=" + window.location.hash.replace(/^\#local:/, '');
        fetch(apiUrl, {
          method: 'PUT',
          body: newPDF,
        });
        return ;
    }

    if(window.location.hash && window.location.hash.match(/^\#dav/)) {
        let headers = new Headers();
        let davToken = await requestDavToken();
        headers.set('Authorization', 'Basic ' + btoa(davToken));
        fetch(window.location.hash.replace('#dav:', ''), {
          method: 'PUT',
          body: newPDF,
          headers: headers
        });
        return ;
    }

    download(newPDF, document.getElementById('input_pdf_upload').files[0].name)
}

function createEventsListener() {
    document.getElementById('form-metadata').addEventListener('keypress', function(e) {
        if(e.target.tagName == "INPUT") {
            setIsChanged(true);
        }
    })
    document.getElementById('form-metadata').addEventListener('change', function(e) {
        if(e.target.tagName == "INPUT") {
            setIsChanged(true);
        }
    })
    document.getElementById('form_metadata_add').addEventListener('submit', function(e) {
        let formData = new FormData(this);
        addMetadata(formData.get('metadata_key'), "", "text", true);
        setIsChanged(true);
        this.classList.add('invisible');
        setTimeout(function() { document.getElementById('form_metadata_add').classList.remove('invisible'); }, 400);
        this.reset();
        e.preventDefault();
    });
    document.getElementById('input_metadata_value').addEventListener('focus', function(e) {
        if(document.getElementById('input_metadata_key').value) {
            document.querySelector('#form_metadata_add button').click();
        }
    });
    document.addEventListener('click', function (event) {
        if (event.target.closest(".delete-metadata")) {
            deleteMetadata(event.target)
            setIsChanged(true)
        }
    })

    document.getElementById('save').addEventListener('click', async function (e) {
        startProcessingMode(this);
        await save()
        setTimeout(function() {endProcessingMode(document.getElementById('save'))}, 500);
    })
    document.getElementById('save_mobile').addEventListener('click', async function (e) {
        this.dataset.loadingText = document.getElementById('save').dataset.loadingText;
        startProcessingMode(this);
        await save()
        setTimeout(function() {endProcessingMode(document.getElementById('save_mobile'))}, 500);
    })
    document.getElementById('save_local').addEventListener('click', async function (e) {
        this.dataset.loadingText = document.getElementById('save').dataset.loadingText;
        startProcessingMode(this);
        await save()
        setTimeout(function() {endProcessingMode(document.getElementById('save_local')); setIsChanged(false);}, 500);
    })
    document.getElementById('save_mobile_local').addEventListener('click', async function (e) {
        this.dataset.loadingText = document.getElementById('save').dataset.loadingText;
        startProcessingMode(this);
        await save()
        setTimeout(function() {endProcessingMode(document.getElementById('save_mobile_local')); setIsChanged(false);}, 500);
    })
    if(document.getElementById('form_ocr')) {
        document.getElementById('form_ocr').addEventListener('submit', async function (e) {
            const form = e.target;
            this.querySelector('input[type="file"]').files = document.getElementById('input_pdf_upload').files;
            const formData = new FormData(form);
            const btn = e.submitter;
            startProcessingMode(btn);
            fetch(form.action, { method: form.method, body: formData })
            .then(async function(response) {
                if(!response.ok) {
                    endProcessingMode(btn);
                    return;
                }
                let pdfBlob = await response.blob();
                let dataTransfer = new DataTransfer();
                dataTransfer.items.add(new File([pdfBlob], "test.pdf", {
                    type: 'application/pdf'
                }));
                document.getElementById('input_pdf_upload').files = dataTransfer.files;
                await loadPDF(document.getElementById('input_pdf_upload').files[0]).catch(function (reason) {
                    console.error(reason);
                });

                document.querySelector('#container-pages').classList.add('text-highlight');
                setTimeout(function() { document.querySelector('#container-pages').classList.remove('text-highlight'); }, 1000)

                endProcessingMode(btn);
            })

            e.preventDefault();

            return false;
        });
    }

    document.getElementById('btn_copy_text').addEventListener('click', function(e) {
        navigator.clipboard.writeText(document.querySelector("#pdf_text").innerText);
        let button = this;
        button.querySelector('i.bi').classList.remove('bi-copy');
        button.querySelector('i.bi').classList.add('bi-clipboard-check');
        setTimeout(function() { button.querySelector('i.bi').classList.remove('bi-clipboard-check'); button.querySelector('i.bi').classList.add('bi-copy'); }, 2000);
    })

    document.getElementById('pdf_text').addEventListener('mouseover', function(e) {
        if(e.target.nodeName != 'SPAN') {
            return;
        }
        followText(e.target, '#pdf_text span', '#container-pages .textLayer span',  false);
    });

    document.getElementById('pdf_text').addEventListener('mouseout', function(e) {
        if(e.target.nodeName != 'SPAN') {
            return;
        }
        followText(e.target, '#pdf_text span', '#container-pages .textLayer span',  true);
    });

    document.getElementById('container-pages').addEventListener('mouseover', function(e) {
        if(e.target.nodeName != 'SPAN') {
            return;
        }
        followText(e.target, '#container-pages .textLayer span', '#pdf_text span', false);
    });

    document.getElementById('container-pages').addEventListener('mouseout', function(e) {
        if(e.target.nodeName != 'SPAN') {
            return;
        }
        followText(e.target, '#container-pages .textLayer span', '#pdf_text span', true);
    });
}

function followText(element, selectorFrom, selectorTo, hide) {
    const indexSpan = Array.from(document.querySelectorAll(selectorFrom)).indexOf(element);
    if(!document.querySelectorAll(selectorTo)[indexSpan]) {
        return;
    }
    let spanPDF = document.querySelectorAll(selectorTo)[indexSpan];
    spanPDF.classList.toggle('active', !hide);
    spanPDF.scrollIntoView({block: "center", inline: "center"});
}

async function pageUpload() {
    document.querySelector('body').classList.remove('bg-light');
    document.getElementById('input_pdf_upload').value = '';
    document.getElementById('page-upload').classList.remove('d-none');
    document.getElementById('page-metadata').classList.add('d-none');
    document.getElementById('input_pdf_upload').focus();
    window.addEventListener('hashchange', function() {
        window.location.reload();
    })
    document.getElementById('input_pdf_upload').addEventListener('change', async function(event) {
        pageMetadata(null);
        if(await canUseCache()) {
            const file = document.getElementById('input_pdf_upload').files[0]
            storeFileInCache(file, file.name);
            history.pushState({}, '', `${REVERSE_PROXY_URL ? '/': ''}${REVERSE_PROXY_URL}/metadata#${file.name}`);
        }
    });
}

async function pageMetadata(url) {
    document.querySelector('body').classList.add('bg-light');
    document.getElementById('page-upload').classList.add('d-none');
    document.getElementById('page-metadata').classList.remove('d-none');
    if(isLocalPath || isDavPath) {
        document.getElementById('save').classList.add('d-none');
        document.getElementById('save_mobile').classList.add('d-none');
        document.getElementById('save_local').classList.remove('d-none');
        document.getElementById('save_mobile_local').classList.remove('d-none');
    }

    if(url && url.match(/^cache:\/\//) && !isDavPath) {
        await loadFileFromCache(url.replace(/^cache:\/\//, ''));
    } else if (url) {
        await loadFileFromUrl(url);
    }

    if(!document.getElementById('input_pdf_upload').files.length) {
        alert("Chargement du PDF impossible");
        document.location = '/metadata';
        return;
    }

    responsiveDisplay();
    createEventsListener();
    await convertInputFileImagesToPDF(document.getElementById('input_pdf_upload'));
    await loadPDF(document.getElementById('input_pdf_upload').files[0]).catch(function (reason) {
        console.error(reason);
    });
};


document.addEventListener('DOMContentLoaded', async function () {
    if(window.location.hash && window.location.hash.match(/^\#http/)) {
        pageMetadata(window.location.hash.replace(/^\#/, ''));
    } else if(window.location.hash && window.location.hash.match(/^\#dav:/)) {
        isDavPath = true;
        pageMetadata(window.location.hash.replace(/^\#dav:/, ''));
    } else if(window.location.hash && window.location.hash.match(/^\#local/)) {
        isLocalPath = true;
        pageMetadata(window.location.origin + "/api/file/get?path=" + window.location.hash.replace(/^\#local:/, ''), '/metadata', window.location.hash.replace(/^\#/, ''));
    } else if(window.location.hash) {
        pageMetadata('cache:///pdf/'+window.location.hash.replace(/^\#/, ''));
    } else {
        pageUpload();
    }

    window.addEventListener('hashchange', function() {
        window.location.reload();
    })
});
